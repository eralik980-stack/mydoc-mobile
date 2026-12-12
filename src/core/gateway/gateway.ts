// Шлюз (BFF) между мобильным приложением и MyDoc API.
// Зачем он нужен, а не прямые вызовы из приложения:
//  1. Токен абонента MyDoc даёт доступ ко ВСЕМ пациентам клиники — его нельзя класть в приложение.
//  2. Права пациента/врача (свои карточки, свои филиалы) проверяются здесь, на сервере, для каждого запроса (ТЗ 3.3, 10).
//  3. Лимит API 1 запрос / 2 с — шлюз держит одну очередь и кэширует справочники.
//  4. Защита от двойной записи и двойного сохранения протокола (ТЗ 9.2) — ключи идемпотентности.

import { MyDocClient, MyDocError } from '../mydoc/client.ts';
import type { Branch, Patient, JournalRecord, PatientSeeing, BookingStaff, BookingAvailability } from '../mydoc/types.ts';
import type { AuthProvider, Identity } from './auth.ts';
import { normalizePhone } from './auth.ts';
import { TEMPLATES, templateForService, validateProtocol, toSeeingDetails, type ProtocolTemplate } from './templates.ts';
import { almatyNow, almatyToday } from '../time.ts';

export type Role = 'patient' | 'doctor';

export class AccessError extends Error {
  code: 'unauthorized' | 'forbidden' | 'validation' | 'conflict';
  fields?: Record<string, string>;
  constructor(code: AccessError['code'], message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'AccessError';
    this.code = code;
    this.fields = fields;
  }
}

type PatientCard = { patientId: number; branchId: number };
type Session = {
  id: string;
  identity: Identity;
  roles: Role[];
  activeRole: Role;
  patientCards: PatientCard[];
  /** карточки с тем же телефоном, но другим ИИН — не привязаны (ТЗ 2.4) */
  skippedCards: number;
  doctorBranches: number[];
  expiresAt: number;
};

export type Clinic = { bin: string; title: string; branches: Branch[] };

export type SessionInfo = {
  token: string;
  name: string;
  roles: Role[];
  activeRole: Role;
  expiresAt: number;
  patient?: { cards: { branchId: number; patientId: number }[]; skippedCards: number };
  doctor?: { userId: number; branchIds: number[] };
};

export type AppointmentView = {
  id: number;
  branchId: number;
  clinic: string;
  branch: string;
  address: string;
  day: string;
  timeFrom: string;
  timeTo: string;
  doctor: string;
  doctorId: number;
  services: { id: number; name: string; cost: number }[];
  status: number;
  statusText: string;
  active: boolean;
  patientId: number;
  patientName?: string;
  seeingId?: number;
};

export type VisitView = {
  id: number;
  branchId: number;
  clinic: string;
  branch: string;
  date: string;
  doctor: string;
  title: string;
  groups: { name: string; data: string }[];
};

export type PaymentsView = {
  branchId: number;
  clinic: string;
  branch: string;
  total: number;
  items: { id: number; date: string; money: number; kind: string; comment: string | null; checkNumber: string | null; checkUrl: string | null; service?: string }[];
};

export const STATUS_TEXT: Record<number, string> = { 1: 'Ожидает подтверждения', 2: 'Приём состоялся', 3: 'Неявка', 4: 'Подтверждена', 5: 'Предоплата внесена' };

const SESSION_TTL = 12 * 3600_000;
const REF_TTL = 10 * 60_000;

function randomToken() {
  const g = globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array; randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  const a = new Uint8Array(16);
  if (g.crypto?.getRandomValues) g.crypto.getRandomValues(a);
  else for (let i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256);
  return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
}

const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_MS = 15 * 60_000;

export class Gateway {
  private api: MyDocClient;
  private auth: AuthProvider;
  private now: () => number;
  private sessions = new Map<string, Session>();
  private cache = new Map<string, { at: number; value: Promise<unknown> }>();
  private idem = new Map<string, Promise<unknown>>();
  /** ТЗ 10: защита от перебора пароля — неудачные попытки по номеру телефона */
  private failures = new Map<string, { count: number; until: number }>();

  constructor(api: MyDocClient, auth: AuthProvider, now: () => number = Date.now) {
    this.api = api;
    this.auth = auth;
    this.now = now;
  }

  /** Сколько реальных запросов ушло в MyDoc — видно на экране «О системе» и в тестах. */
  get apiRequests() {
    return this.api.requestsSent;
  }

  // ---------- кэш справочников (экономит лимит 1 запрос / 2 с) ----------
  private cached<T>(key: string, load: () => Promise<T>, ttl = REF_TTL): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < ttl) return hit.value as Promise<T>;
    const value = load();
    this.cache.set(key, { at: this.now(), value });
    value.catch(() => this.cache.delete(key));
    return value;
  }
  /**
   * Прогрев справочников (филиалы, сотрудники, услуги) при старте шлюза и раз в 9 минут.
   * При лимите 1 запрос / 2 с холодная главная пациента с тремя карточками стоит 13 запросов (~26 с);
   * с прогретым кэшем — 2 + 2 на карточку (8 запросов, ~16 с), повторное открытие в течение 15 с — 0.
   */
  async warmup() {
    const before = this.api.requestsSent;
    for (const k of [...this.cache.keys()]) if (k === 'branches' || k.startsWith('users:') || k.startsWith('services:')) this.cache.delete(k);
    const branches = await this.branchesAll();
    for (const b of branches) await Promise.all([this.usersOf(b.id), this.servicesOf(b.id)]);
    return { branches: branches.length, requests: this.api.requestsSent - before };
  }

  private branchesAll() {
    return this.cached('branches', () => this.api.branches({ limit: 100 }));
  }
  private usersOf(branchId: number) {
    return this.cached(`users:${branchId}`, () => this.api.users({ branch_id: branchId, limit: 100 }));
  }
  private servicesOf(branchId: number) {
    return this.cached(`services:${branchId}`, () => this.api.services({ branch_id: branchId, limit: 100 }));
  }
  private async branch(id: number) {
    const b = (await this.branchesAll()).find((x) => x.id === id);
    if (!b) throw new AccessError('forbidden', 'Филиал недоступен');
    return b;
  }
  private clinicTitle(b: Branch) {
    const m = b.name.match(/«([^»]+)»/);
    return m ? m[1] : b.short_name;
  }
  private branchTitle(b: Branch) {
    return b.short_name.includes('·') ? b.short_name.split('·')[1].trim() : 'Основной филиал';
  }
  private address(b: Branch) {
    const parts = b.name.split(/—|,/).map((s) => s.trim());
    return parts.slice(1).join(', ').replace(/^Центр, |^Север, /, '');
  }

  // ---------- сессии и роли ----------
  private session(token: string | undefined): Session {
    const s = token ? this.sessions.get(token) : undefined;
    if (!s || s.expiresAt < this.now()) {
      if (s) this.sessions.delete(s.id);
      throw new AccessError('unauthorized', 'Сессия истекла, войдите снова');
    }
    return s;
  }
  private require(token: string | undefined, role: Role) {
    const s = this.session(token);
    if (s.activeRole !== role) throw new AccessError('forbidden', role === 'doctor' ? 'Раздел доступен только в роли врача' : 'Раздел доступен только в роли пациента');
    return s;
  }

  private async openSession(identity: Identity): Promise<SessionInfo> {
    const roles: Role[] = [];
    let patientCards: PatientCard[] = [];
    let skippedCards = 0;
    let doctorBranches: number[] = [];

    if (identity.patientIin || identity.patientFio) {
      const linked = await this.linkPatientCards(identity);
      patientCards = linked.cards;
      skippedCards = linked.skipped;
      if (patientCards.length) roles.push('patient');
    }
    if (identity.doctorUserId) {
      const allowed = new Set((await this.branchesAll()).map((b) => b.id));
      const ups = await this.api.userPositions({ user_id: identity.doctorUserId, limit: 100 });
      doctorBranches = [...new Set(ups.map((u) => u.branch_id))].filter((b) => allowed.has(b));
      if (doctorBranches.length) roles.push('doctor');
    }
    if (!roles.length) throw new AccessError('forbidden', 'Учётная запись не связана ни с одной клиникой MyDoc');
    const s: Session = {
      id: randomToken(),
      identity,
      roles,
      activeRole: roles.includes('doctor') && !roles.includes('patient') ? 'doctor' : roles[0],
      patientCards,
      skippedCards,
      doctorBranches,
      expiresAt: this.now() + SESSION_TTL,
    };
    this.sessions.set(s.id, s);
    return this.info(s);
  }

  /**
   * ТЗ 2.4: ищем существующие карточки, дубликаты не создаём.
   * Приоритет — ИИН. Телефон и ФИО — только если ИИН неизвестен, и только при точном совпадении обоих.
   * Карточки с тем же телефоном, но другим ИИН (например, ребёнок на номере родителя) не привязываются.
   */
  async linkPatientCards(identity: Identity): Promise<{ cards: PatientCard[]; skipped: number }> {
    const byPhone = await this.api.patients({ phone: identity.phone });
    let matched: Patient[];
    if (identity.patientIin) {
      const byIin = await this.api.patients({ iin: identity.patientIin });
      matched = byIin;
    } else {
      const fio = (identity.patientFio ?? '').trim().toLowerCase();
      matched = byPhone.filter((p) => fio && p.fio.trim().toLowerCase() === fio);
    }
    const ids = new Set(matched.map((p) => p.id));
    const skipped = byPhone.filter((p) => !ids.has(p.id)).length;
    return { cards: matched.map((p) => ({ patientId: p.id, branchId: p.branch_id })), skipped };
  }

  private info(s: Session): SessionInfo {
    return {
      token: s.id,
      name: s.identity.patientFio ?? '',
      roles: s.roles,
      activeRole: s.activeRole,
      expiresAt: s.expiresAt,
      patient: s.roles.includes('patient') ? { cards: s.patientCards, skippedCards: s.skippedCards } : undefined,
      doctor: s.roles.includes('doctor') ? { userId: s.identity.doctorUserId!, branchIds: s.doctorBranches } : undefined,
    };
  }

  async login(phone: string, password: string) {
    const key = normalizePhone(phone);
    const f = this.failures.get(key);
    if (f && f.count >= MAX_LOGIN_FAILURES && f.until > this.now()) {
      const min = Math.ceil((f.until - this.now()) / 60_000);
      throw new AccessError('unauthorized', `Слишком много неудачных попыток. Попробуйте через ${min} мин или войдите по коду WhatsApp`);
    }
    const id = await this.auth.verifyPassword(key, password);
    if (!id) {
      const count = f && f.until > this.now() ? f.count + 1 : 1;
      this.failures.set(key, { count, until: this.now() + LOCKOUT_MS });
      throw new AccessError('unauthorized', 'Неверный номер или пароль');
    }
    this.failures.delete(key);
    const info = await this.openSession(id);
    if (!info.name && id.doctorUserId) info.name = await this.doctorName(id.doctorUserId, info.doctor!.branchIds[0]);
    this.sessions.get(info.token)!.identity.patientFio ||= info.name;
    return info;
  }

  async requestOtp(phone: string) {
    const r = await this.auth.sendDoctorOtp(normalizePhone(phone));
    if (!r.sent) throw new AccessError('unauthorized', 'Номер не найден среди врачей MyDoc');
    const d = normalizePhone(phone);
    return { sentTo: `+${d.slice(0, 1)} ${d.slice(1, 4)} ***-**-${d.slice(-2)}`, demoCode: r.demoCode };
  }

  async loginOtp(phone: string, code: string) {
    const id = await this.auth.verifyDoctorOtp(normalizePhone(phone), code);
    if (!id) throw new AccessError('unauthorized', 'Неверный или просроченный код');
    const info = await this.openSession(id);
    info.name = await this.doctorName(id.doctorUserId!, info.doctor!.branchIds[0]);
    this.sessions.get(info.token)!.identity.patientFio = info.name;
    return info;
  }

  private async doctorName(userId: number, branchId: number) {
    return (await this.usersOf(branchId)).find((u) => u.id === userId)?.fullname ?? 'Врач';
  }

  me(token: string) {
    return this.info(this.session(token));
  }

  /** ТЗ 2.3: переключение роли не расширяет доступ — каждая операция проверяет активную роль. */
  switchRole(token: string, role: Role) {
    const s = this.session(token);
    if (!s.roles.includes(role)) throw new AccessError('forbidden', 'Эта роль недоступна для учётной записи');
    s.activeRole = role;
    return this.info(s);
  }

  logout(token: string) {
    this.sessions.delete(token);
  }

  // ---------- клиники ----------
  private async groupClinics(branchIds: number[]): Promise<Clinic[]> {
    const all = await this.branchesAll();
    const out = new Map<string, Clinic>();
    for (const b of all.filter((x) => branchIds.includes(x.id))) {
      const c = out.get(b.bin) ?? { bin: b.bin, title: this.clinicTitle(b), branches: [] };
      c.branches.push(b);
      out.set(b.bin, c);
    }
    return [...out.values()];
  }

  /** ТЗ 3.1: клиники, где у пациента есть карточка, + все клиники платформы для новой записи. */
  async patientClinics(token: string) {
    const s = this.require(token, 'patient');
    const mine = s.patientCards.map((c) => c.branchId);
    const all = (await this.branchesAll()).map((b) => b.id);
    return { mine: await this.groupClinics(mine), all: await this.groupClinics(all) };
  }

  /** ТЗ 3.2: врач видит только свои филиалы. */
  async doctorClinics(token: string) {
    const s = this.require(token, 'doctor');
    return this.groupClinics(s.doctorBranches);
  }

  // ---------- запись к врачу ----------
  async bookingServices(token: string, branchId: number) {
    this.require(token, 'patient');
    await this.branch(branchId);
    return this.cached(`bsvc:${branchId}`, () => this.api.bookingServices(branchId));
  }

  async bookingStaff(token: string, branchId: number, serviceId: number): Promise<BookingStaff[]> {
    this.require(token, 'patient');
    return this.cached(`bstaff:${branchId}:${serviceId}`, () => this.api.bookingStaff(branchId, [serviceId]));
  }

  async availability(token: string, branchId: number, serviceId: number, staffId: number, day?: string): Promise<BookingAvailability> {
    this.require(token, 'patient');
    return this.api.bookingAvailability(branchId, [serviceId], staffId, day);
  }

  /** Создание записи. Повтор с тем же ключом (двойной тап, повтор после обрыва сети) вернёт ту же запись. */
  async book(token: string, p: { branchId: number; serviceId: number; staffId: number; day: string; time: string; idempotencyKey: string }) {
    const s = this.require(token, 'patient');
    const key = `book:${s.identity.phone}:${p.idempotencyKey}`;
    const prev = this.idem.get(key);
    if (prev) return prev as ReturnType<MyDocClient['createAppointment']>;
    const card = s.patientCards.find((c) => c.branchId === p.branchId);
    if (!card) {
      // Нет карточки в этом филиале: в MyDoc это сценарий B (POST /appointments с cl_* по ИИН; МИС сама найдёт карточку по ИИН).
      throw new AccessError('validation', 'В этой клинике у вас ещё нет карточки. Первичная запись — через регистратуру (сценарий согласуется с MyDoc).');
    }
    const run = this.api
      .createAppointment({ branch_id: p.branchId, master_id: p.staffId, service_ids: [p.serviceId], day: p.day, time_from: p.time, country_id: 1, source: 1, cl_id: card.patientId })
      .then((r) => {
        this.invalidate(`journal:p:`);
        return r;
      });
    this.idem.set(key, run);
    run.catch(() => this.idem.delete(key));
    return run;
  }

  private invalidate(prefix: string) {
    for (const k of this.cache.keys()) if (k.startsWith(prefix)) this.cache.delete(k);
  }

  private async decorate(records: JournalRecord[], seeing: PatientSeeing[] = []): Promise<AppointmentView[]> {
    const out: AppointmentView[] = [];
    for (const r of records) {
      const b = await this.branch(r.branch_id);
      const [users, services] = await Promise.all([this.usersOf(r.branch_id), this.servicesOf(r.branch_id)]);
      const seen = seeing.find((x) => x.branch_id === r.branch_id && x.patient_id === r.patient_id && x.user_id === r.master_id && x.create_date.slice(0, 10) === r.day);
      out.push({
        id: r.id,
        branchId: r.branch_id,
        clinic: this.clinicTitle(b),
        branch: this.branchTitle(b),
        address: this.address(b),
        day: r.day,
        timeFrom: r.timefrom.slice(0, 5),
        timeTo: r.timeto.slice(0, 5),
        doctor: users.find((u) => u.id === r.master_id)?.fullname ?? `Врач #${r.master_id}`,
        doctorId: r.master_id,
        services: r.details.map((d) => ({ id: d.service_id, name: services.find((sv) => sv.id === d.service_id)?.name ?? 'Услуга', cost: Number(d.cost) })),
        status: r.status,
        statusText: r.rec_status === 0 ? 'Отменена' : STATUS_TEXT[r.status] ?? '—',
        active: r.rec_status === 1,
        patientId: r.patient_id,
        seeingId: seen?.id,
      });
    }
    return out;
  }

  /** ТЗ 4.3, 4.4: предстоящие и прошлые записи по всем клиникам пациента, каждая — с клиникой, филиалом, датой. */
  async myAppointments(token: string) {
    const s = this.require(token, 'patient');
    const today = almatyToday(this.now());
    const nowStr = almatyNow(this.now());
    const records: JournalRecord[] = [];
    const seeing: PatientSeeing[] = [];
    for (const c of s.patientCards) {
      records.push(...(await this.cached(`journal:p:${c.patientId}`, () => this.api.journal({ patient_id: c.patientId, branch_id: c.branchId }), 15_000)));
      seeing.push(...(await this.cached(`seeing:p:${c.patientId}`, () => this.api.patientSeeing({ patient_id: c.patientId, branch_id: c.branchId }), 15_000)));
    }
    // защита от подмены: показываем только записи своих карточек
    const own = records.filter((r) => s.patientCards.some((c) => c.patientId === r.patient_id && c.branchId === r.branch_id));
    const views = await this.decorate(own, seeing);
    const upcoming = views.filter((v) => v.active && `${v.day} ${v.timeFrom}:00` >= nowStr).sort((a, b) => (a.day + a.timeFrom).localeCompare(b.day + b.timeFrom));
    const past = views.filter((v) => v.active && `${v.day} ${v.timeFrom}:00` < nowStr).sort((a, b) => (b.day + b.timeFrom).localeCompare(a.day + a.timeFrom));
    return { today, upcoming, past };
  }

  private ownRecord(s: Session, recordId: number, records: AppointmentView[]) {
    const r = records.find((x) => x.id === recordId);
    if (!r || !s.patientCards.some((c) => c.patientId === r.patientId)) throw new AccessError('forbidden', 'Запись не найдена');
    return r;
  }

  async cancel(token: string, recordId: number) {
    const s = this.require(token, 'patient');
    const { upcoming } = await this.myAppointments(token);
    const r = this.ownRecord(s, recordId, upcoming);
    const res = await this.api.cancelAppointment(r.id, r.branchId, 'Отменено пациентом в мобильном приложении');
    this.invalidate('journal:p:');
    return res;
  }

  async reschedule(token: string, recordId: number, day: string, time: string) {
    const s = this.require(token, 'patient');
    const { upcoming } = await this.myAppointments(token);
    const r = this.ownRecord(s, recordId, upcoming);
    const res = await this.api.moveAppointment(r.id, { day, time_from: time, master_id: r.doctorId, service_ids: r.services.map((x) => x.id) });
    this.invalidate('journal:p:');
    return res;
  }

  async rescheduleOptions(token: string, recordId: number, day?: string) {
    const s = this.require(token, 'patient');
    const { upcoming } = await this.myAppointments(token);
    const r = this.ownRecord(s, recordId, upcoming);
    return this.api.bookingAvailability(r.branchId, r.services.map((x) => x.id), r.doctorId, day);
  }

  private toVisit(ps: PatientSeeing, b: Branch, doctor: string): VisitView {
    const groups = [...ps.details].sort((a, z) => a.group_num - z.group_num).map((d) => ({ name: d.group_name, data: d.data }));
    const title = groups.find((g) => g.name === 'Шаблон')?.data ?? 'Приём';
    return { id: ps.id, branchId: ps.branch_id, clinic: this.clinicTitle(b), branch: this.branchTitle(b), date: ps.create_date, doctor, title, groups: groups.filter((g) => g.name !== 'Шаблон') };
  }

  /** ТЗ 4.5: протокол приёма — только из своих карточек. */
  async myVisit(token: string, seeingId: number): Promise<VisitView> {
    const s = this.require(token, 'patient');
    for (const c of s.patientCards) {
      const list = await this.cached(`seeing:p:${c.patientId}`, () => this.api.patientSeeing({ patient_id: c.patientId, branch_id: c.branchId }), 15_000);
      const ps = list.find((x) => x.id === seeingId);
      if (ps && ps.patient_id === c.patientId) {
        const b = await this.branch(ps.branch_id);
        return this.toVisit(ps, b, await this.doctorName(ps.user_id, ps.branch_id));
      }
    }
    throw new AccessError('forbidden', 'Протокол не найден');
  }

  /** ТЗ 4.10 + 3.1: платежи раздельно по каждой клинике. */
  async myPayments(token: string): Promise<PaymentsView[]> {
    const s = this.require(token, 'patient');
    const out: PaymentsView[] = [];
    for (const c of s.patientCards) {
      const b = await this.branch(c.branchId);
      const [pays, checks, services] = await Promise.all([
        this.api.journalPayments({ client_id: c.patientId, branch_id: c.branchId }),
        this.api.paymentChecks({ patient_id: c.patientId, branch_id: c.branchId, limit: 100 }),
        this.servicesOf(c.branchId),
      ]);
      const journal = await this.cached(`journal:p:${c.patientId}`, () => this.api.journal({ patient_id: c.patientId, branch_id: c.branchId }), 15_000);
      const items = pays
        .filter((p) => p.client_id === c.patientId && p.branch_id === c.branchId && p.status === 1)
        .map((p) => {
          const ch = checks.find((x) => x.id === p.check_id);
          const rec = journal.find((r) => r.id === p.record_id);
          const svc = rec ? services.find((sv) => sv.id === rec.details[0]?.service_id)?.name : undefined;
          return { id: p.id, date: p.date, money: Number(p.money), kind: p.operation_type === 'refund' ? 'Возврат' : 'Оплата', comment: p.comment, checkNumber: ch?.number ?? null, checkUrl: ch?.url ?? null, service: svc };
        })
        .sort((a, z) => z.date.localeCompare(a.date));
      out.push({ branchId: c.branchId, clinic: this.clinicTitle(b), branch: this.branchTitle(b), total: items.reduce((a, x) => a + (x.kind === 'Возврат' ? -x.money : x.money), 0), items });
    }
    return out;
  }

  // ---------- кабинет врача ----------
  private requireDoctorBranch(token: string, branchId: number) {
    const s = this.require(token, 'doctor');
    if (!s.doctorBranches.includes(branchId)) throw new AccessError('forbidden', 'Нет доступа к этому филиалу');
    return s;
  }

  /** ТЗ 5.1, 5.2: расписание врача на день в выбранном филиале. */
  async schedule(token: string, branchId: number, day: string) {
    const s = this.requireDoctorBranch(token, branchId);
    const uid = s.identity.doctorUserId!;
    const [records, wt] = await Promise.all([
      this.api.journal({ master_id: uid, branch_id: branchId, day, rec_status: 1 }),
      this.api.worktime({ user_id: uid, branch_id: branchId, day }),
    ]);
    const own = records.filter((r) => r.master_id === uid && r.branch_id === branchId);
    const views = await this.decorate(own);
    const patients = await this.patientsByIds(branchId, [...new Set(own.map((r) => r.patient_id))]);
    for (const v of views) v.patientName = patients.get(v.patientId)?.fio;
    views.sort((a, z) => a.timeFrom.localeCompare(z.timeFrom));
    return { day, workTime: wt[0] ? { from: wt[0].time_from.slice(0, 5), to: wt[0].time_to.slice(0, 5) } : null, appointments: views };
  }

  private async patientsByIds(branchId: number, ids: number[]) {
    const out = new Map<number, Patient>();
    for (const id of ids) {
      const p = await this.cached(`patient:${branchId}:${id}`, () => this.api.patients({ id, branch_id: branchId }));
      if (p[0]) out.set(id, p[0]);
    }
    return out;
  }

  /**
   * ТЗ 5.3, 5.4: карточка пациента. Врач открывает пациента только если у него есть запись к этому врачу
   * в этом филиале; история — только по филиалам, доступным врачу (данные других клиник не смешиваются).
   */
  async patientCard(token: string, branchId: number, patientId: number) {
    const s = this.requireDoctorBranch(token, branchId);
    const uid = s.identity.doctorUserId!;
    const p = (await this.api.patients({ id: patientId, branch_id: branchId }))[0];
    if (!p) throw new AccessError('forbidden', 'Пациент не найден');
    const records = await this.api.journal({ patient_id: patientId, branch_id: branchId });
    if (!records.some((r) => r.master_id === uid)) throw new AccessError('forbidden', 'Пациент не записан к вам — карточка недоступна');
    const seeing = await this.api.patientSeeing({ patient_id: patientId, branch_id: branchId });
    const b = await this.branch(branchId);
    const visits: VisitView[] = [];
    for (const ps of seeing.filter((x) => x.branch_id === branchId).sort((a, z) => z.create_date.localeCompare(a.create_date))) {
      visits.push(this.toVisit(ps, b, await this.doctorName(ps.user_id, ps.branch_id)));
    }
    const appts = (await this.decorate(records.filter((r) => r.rec_status === 1), seeing)).sort((a, z) => (z.day + z.timeFrom).localeCompare(a.day + a.timeFrom));
    const age = Math.floor((Date.parse(almatyToday(this.now())) - Date.parse(p.dob)) / (365.25 * 86400_000));
    return {
      patient: { id: p.id, fio: p.fio, dob: p.dob, age, sex: p.sex === 1 ? 'муж.' : 'жен.', phone: p.phone, iinMasked: p.iin ? `${p.iin.slice(0, 6)}******` : '—', branchId },
      visits,
      appointments: appts,
    };
  }

  templates(token: string) {
    this.require(token, 'doctor');
    return TEMPLATES;
  }

  templateFor(token: string, serviceId?: number): ProtocolTemplate {
    this.require(token, 'doctor');
    return templateForService(serviceId);
  }

  /** ТЗ 5.6: смена статуса приёма (пришёл / не пришёл). */
  async setVisitStatus(token: string, branchId: number, recordId: number, status: 2 | 3 | 4) {
    const s = this.requireDoctorBranch(token, branchId);
    const r = (await this.api.journal({ id: recordId, branch_id: branchId }))[0];
    if (!r || r.master_id !== s.identity.doctorUserId) throw new AccessError('forbidden', 'Запись не найдена');
    return this.api.setAppointmentStatus(recordId, branchId, status);
  }

  /** ТЗ 5.7–5.9: заполнить шаблон протокола и сохранить в MyDoc (формат patient-seeing). */
  async saveProtocol(token: string, p: { branchId: number; recordId: number; templateId: string; values: Record<string, string>; idempotencyKey: string }) {
    const s = this.requireDoctorBranch(token, p.branchId);
    const t = TEMPLATES.find((x) => x.id === p.templateId);
    if (!t) throw new AccessError('validation', 'Шаблон не найден');
    const errors = validateProtocol(t, p.values);
    if (Object.keys(errors).length) throw new AccessError('validation', 'Заполните обязательные поля', errors);
    const r = (await this.api.journal({ id: p.recordId, branch_id: p.branchId }))[0];
    if (!r || r.master_id !== s.identity.doctorUserId) throw new AccessError('forbidden', 'Запись не найдена');
    const key = `proto:${p.idempotencyKey}`;
    const prev = this.idem.get(key);
    if (prev) return prev as Promise<{ id: number }>;
    const run = this.api.saveProtocol({
      branch_id: p.branchId,
      patient_id: r.patient_id,
      user_id: s.identity.doctorUserId!,
      record_id: r.id,
      template_id: t.id,
      details: toSeeingDetails(t, p.values),
      idempotency_key: p.idempotencyKey,
    });
    this.idem.set(key, run);
    run.catch(() => this.idem.delete(key));
    const res = await run;
    if (r.status !== 2) await this.api.setAppointmentStatus(r.id, p.branchId, 2).catch(() => undefined);
    this.invalidate('seeing:p:');
    return res;
  }
}

export function describeError(e: unknown): { message: string; fields?: Record<string, string>; code?: string } {
  if (e instanceof AccessError) return { message: e.message, fields: e.fields, code: e.code };
  if (e instanceof MyDocError) return { message: e.retryable ? 'Нет связи с сервером MyDoc. Проверьте интернет и повторите.' : e.message, code: e.retryable ? 'network' : 'api' };
  const err = e as { message?: string; fields?: Record<string, string>; code?: string };
  return { message: err?.message ?? 'Неизвестная ошибка', fields: err?.fields, code: err?.code };
}
