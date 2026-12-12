// Мок MyDoc API v1.1: те же пути, параметры, конверт ответа и коды ошибок, что в документации.
// Используется (1) в демо-режиме приложения, когда нет токена, (2) в тестах.
// Два ПРЕДЛАГАЕМЫХ метода (нет в API v1.1) помечены как proposed — см. docs/API_GAPS.md.

import type { Transport, TransportRequest, TransportResponse } from './client.ts';
import type { MockDb } from './fixtures.ts';
import type { JournalRecord, BookingAvailability, Slot } from './types.ts';
import { almatyNow, toMinutes, fromMinutes, addDays } from '../time.ts';

export type MockOptions = {
  /** токен абонента → разрешённые филиалы */
  tokens?: Record<string, number[]>;
  token?: string;
  latencyMs?: number;
  /** включить реальный лимит 1 запрос / 2 с — чтобы тесты ловили нарушение */
  enforceRateLimit?: boolean;
  now?: () => number;
  /** отключить предлагаемые методы — поведение настоящего API v1.1 */
  proposedEndpoints?: boolean;
};

const ok = (Data: unknown, Pagination: unknown = null): TransportResponse => ({ status: 200, json: { IsSuccess: true, Error: null, Data, Pagination } });
const fail = (status: number, Error: string): TransportResponse => ({ status, json: { IsSuccess: false, Error, Data: null, Pagination: null } });

const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
const str = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v));
const csv = (v: unknown) => String(v ?? '').split(',').map((x) => Number(x.trim())).filter(Boolean);

function cursorPage<T extends { id: number }>(items: T[], q: Record<string, unknown>) {
  const limit = Math.min(Math.max(num(q.limit) ?? 50, 1), 100);
  const sorted = [...items].sort((a, b) => a.id - b.id);
  const after = num(q.cursor) ?? 0;
  const rest = sorted.filter((x) => x.id > after);
  const page = rest.slice(0, limit);
  const hasMore = rest.length > limit;
  return ok(page, { Limit: limit, TotalCount: items.length, NextCursor: hasMore ? String(page[page.length - 1].id) : null, HasMore: hasMore });
}

function offsetPage<T>(items: T[], q: Record<string, unknown>) {
  const limit = Math.min(Math.max(num(q.limit) ?? 50, 1), 100);
  const page = Math.min(Math.max(num(q.page) ?? 1, 1), 1000);
  return ok(items.slice((page - 1) * limit, page * limit), { TotalCount: items.length, Page: page, Limit: limit, TotalPages: Math.max(1, Math.ceil(items.length / limit)) });
}

export function createMockServer(db: MockDb, opts: MockOptions = {}) {
  const tokens = opts.tokens ?? { 'demo-subscriber-token': [1, 2, 3] };
  const now = opts.now ?? Date.now;
  const proposed = opts.proposedEndpoints ?? true;
  let lastAt = -Infinity;
  const stats = { requests: 0, rateLimitViolations: 0 };

  const slotsFor = (branch_id: number, master_id: number, service_ids: number[], day: string): { slots: Slot[]; duration: number } => {
    const duration = service_ids.reduce((s, id) => s + (db.services.find((x) => x.id === id)?.duration ?? 0), 0) || 30;
    const wt = db.worktime.find((w) => w.day === day && w.user_id === master_id && w.branch_id === branch_id);
    if (!wt) return { slots: [], duration };
    // запись врача занята в любом филиале — врач не может быть в двух местах
    const taken = db.journal.filter((r) => r.master_id === master_id && r.day === day && r.rec_status === 1).map((r) => [toMinutes(r.timefrom), toMinutes(r.timeto)]);
    const slots: Slot[] = [];
    const start = toMinutes(wt.time_from);
    const end = toMinutes(wt.time_to);
    const nowStr = almatyNow(now());
    for (let t = start; t + duration <= end; t += 30) {
      if (taken.some(([a, b]) => t < b && t + duration > a)) continue;
      if (`${day} ${fromMinutes(t)}:00` <= nowStr) continue;
      slots.push({ from: t * 60, to: (t + duration) * 60, from_time: fromMinutes(t), to_time: fromMinutes(t + duration) });
    }
    return { slots, duration };
  };

  const handle = (req: TransportRequest, allowed: number[]): TransportResponse => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const path = req.path.replace(/\/$/, '');
    const branchGuard = (branch_id: number | undefined) => branch_id !== undefined && !allowed.includes(branch_id);
    const inAllowed = <T extends { branch_id: number }>(xs: T[]) => xs.filter((x) => allowed.includes(x.branch_id) && (num(q.branch_id) === undefined || x.branch_id === num(q.branch_id)));

    if (req.method === 'GET') {
      if (path === '/branches') return offsetPage(db.branches.filter((x) => allowed.includes(x.id) && (num(q.id) === undefined || x.id === num(q.id))), q);
      const mBranch = path.match(/^\/branches\/(\d+)$/);
      if (mBranch) {
        const br = db.branches.find((x) => x.id === Number(mBranch[1]) && allowed.includes(x.id));
        return br ? ok(br) : fail(404, 'Филиал не найден');
      }
      if (path === '/patients') {
        if (branchGuard(num(q.branch_id))) return fail(403, 'Нет доступа к филиалу');
        let xs = inAllowed(db.patients);
        if (num(q.id) !== undefined) xs = xs.filter((x) => x.id === num(q.id));
        if (str(q.phone)) xs = xs.filter((x) => x.phone === str(q.phone));
        if (str(q.iin)) xs = xs.filter((x) => x.iin === str(q.iin));
        if (str(q.fio)) xs = xs.filter((x) => x.fio.toLowerCase().includes(str(q.fio)!.toLowerCase()));
        return cursorPage(xs, q);
      }
      if (path === '/services') return offsetPage(inAllowed(db.services).filter((x) => num(q.id) === undefined || x.id === num(q.id)), q);
      if (path === '/servicecategories') return offsetPage(inAllowed(db.categories), q);
      if (path === '/users') {
        const ids = new Set(db.userPositions.filter((u) => allowed.includes(u.branch_id) && (num(q.branch_id) === undefined || u.branch_id === num(q.branch_id))).map((u) => u.user_id));
        return offsetPage(db.users.filter((u) => ids.has(u.id) && (num(q.id) === undefined || u.id === num(q.id))), q);
      }
      if (path === '/positions') return offsetPage(inAllowed(db.positions), q);
      if (path === '/userpositions') return offsetPage(inAllowed(db.userPositions).filter((x) => num(q.user_id) === undefined || x.user_id === num(q.user_id)), q);
      if (path === '/worktime') {
        return offsetPage(inAllowed(db.worktime).filter((x) => (num(q.user_id) === undefined || x.user_id === num(q.user_id)) && (str(q.day) === undefined || x.day === str(q.day))), q);
      }
      if (path === '/bookingservices') {
        const br = num(q.branch_id);
        if (br === undefined) return fail(400, 'Параметр branch_id обязателен');
        if (branchGuard(br)) return fail(403, 'Нет доступа к филиалу');
        const services = db.services.filter((s) => s.branch_id === br && s.show_mydoc === 1).map((s) => ({
          id: s.id, cat_id: s.cat_id, branch_id: s.branch_id, name: s.name, cost: s.cost, minCost: s.cost, maxCost: s.cost, duration: s.duration, isonline: s.isonline, status: s.status,
          slots_count: 0, max_window: 30, first_date: null,
        }));
        return ok({ categories: db.categories.filter((c) => c.branch_id === br), services });
      }
      if (path === '/bookingstaff') {
        const br = num(q.branch_id);
        if (br === undefined) return fail(400, 'Параметр branch_id обязателен');
        if (branchGuard(br)) return fail(403, 'Нет доступа к филиалу');
        const sids = csv(q.service_ids);
        const staff = db.userPositions
          .filter((up) => up.branch_id === br && sids.every((s) => db.staffServices[up.user_id]?.includes(s)))
          .map((up, i) => {
            const u = db.users.find((x) => x.id === up.user_id)!;
            const pos = db.positions.find((p) => p.id === up.pos_id)!;
            const svcs = db.services.filter((s) => sids.includes(s.id));
            return { id: u.id, fullname: u.fullname, position: pos.name, photo: null, reviews_count: 12 + u.id % 7 * 5, rating: 4 + (u.id % 3) / 3, duration: svcs.reduce((a, s) => a + s.duration, 0), cost: String(svcs.reduce((a, s) => a + Number(s.cost), 0)), sort: i };
          });
        return ok(staff);
      }
      if (path === '/bookingavailability') {
        const br = num(q.branch_id);
        const staff = num(q.staff_id);
        const sids = csv(q.service_ids);
        if (br === undefined || staff === undefined || !sids.length) return fail(400, 'Параметры branch_id, service_ids, staff_id обязательны');
        if (branchGuard(br)) return fail(403, 'Нет доступа к филиалу');
        const dt = str(q.datetime);
        if (dt && !/^\d{4}-\d{2}-\d{2}$/.test(dt)) return ok(null); // как в документации: неверный формат → IsSuccess=false
        const today = db.today;
        const available_dates: string[] = [];
        for (let i = 0; i < 30; i++) {
          const d = addDays(today, i);
          if (slotsFor(br, staff, sids, d).slots.length) available_dates.push(d);
        }
        const date = dt ?? available_dates[0] ?? today;
        const { slots, duration } = slotsFor(br, staff, sids, date);
        const data: BookingAvailability = { date, date_ts: Math.floor(Date.parse(date + 'T00:00:00+05:00') / 1000), master_id: staff, service_ids: sids, min_duration: duration, slots, available_dates };
        return ok(data);
      }
      if (path === '/journal') {
        let xs = inAllowed(db.journal);
        if (num(q.patient_id) !== undefined) xs = xs.filter((x) => x.patient_id === num(q.patient_id));
        if (num(q.master_id) !== undefined) xs = xs.filter((x) => x.master_id === num(q.master_id));
        if (str(q.day)) xs = xs.filter((x) => x.day === str(q.day));
        if (num(q.rec_status) !== undefined) xs = xs.filter((x) => x.rec_status === num(q.rec_status));
        if (num(q.id) !== undefined) xs = xs.filter((x) => x.id === num(q.id));
        return cursorPage(xs, q);
      }
      if (path === '/patient-seeing') {
        let xs = inAllowed(db.seeing);
        if (num(q.patient_id) !== undefined) xs = xs.filter((x) => x.patient_id === num(q.patient_id));
        if (num(q.user_id) !== undefined) xs = xs.filter((x) => x.user_id === num(q.user_id));
        if (num(q.id) !== undefined) xs = xs.filter((x) => x.id === num(q.id));
        return cursorPage(xs, q);
      }
      if (path === '/journalpayments') {
        let xs = inAllowed(db.payments);
        if (num(q.client_id) !== undefined) xs = xs.filter((x) => x.client_id === num(q.client_id));
        return cursorPage(xs, q);
      }
      if (path === '/paymentchecks') {
        let xs = inAllowed(db.checks);
        if (num(q.patient_id) !== undefined) xs = xs.filter((x) => x.patient_id === num(q.patient_id));
        return offsetPage(xs, q);
      }
      return fail(404, 'Метод не найден');
    }

    if (req.method === 'POST' && path === '/appointments') {
      const br = num(b.branch_id);
      const master = num(b.master_id);
      const sids = csv(b.service_ids);
      const day = str(b.day);
      const timeFrom = str(b.time_from);
      if (!br || !master || !sids.length || !day || !timeFrom || !num(b.country_id) || !num(b.source)) return fail(422, 'Не заполнены обязательные поля');
      if (branchGuard(br)) return fail(403, 'Нет доступа к филиалу');
      const clId = num(b.cl_id);
      const patient = db.patients.find((p) => p.id === clId && p.branch_id === br);
      if (!patient) return fail(404, 'Пациент не найден');
      if (patient.online_access !== 1) return fail(422, 'У пациента нет доступа к онлайн-записи');
      const { slots, duration } = slotsFor(br, master, sids, day);
      const slot = slots.find((s) => s.from_time === timeFrom.slice(0, 5));
      if (!slot) return fail(409, 'Выбранное время уже занято');
      const total = sids.reduce((a, id) => a + Number(db.services.find((s) => s.id === id)?.cost ?? 0), 0);
      const r: JournalRecord = {
        id: ++db.seq, patient_id: patient.id, dateadd: almatyNow(now()), day, timefrom: slot.from_time + ':00', timeto: slot.to_time + ':00', send_notice: 1, comment: null,
        master_id: master, status: 1, rec_status: 1, token: `rec${db.seq}`, branch_id: br, last_update_time: almatyNow(now()),
        details: sids.map((sid, i) => {
          const s = db.services.find((x) => x.id === sid)!;
          return { detail_id: db.seq * 10 + i, service_id: sid, cost: s.cost, serv_cost: s.cost, sal_value: '0', duration: s.duration, detail_status: 1 };
        }),
      };
      db.journal.push(r);
      return ok({ id: r.id, token: r.token, day, time_from: slot.from_time, time_to: slot.to_time, master_id: master, patient_id: patient.id, is_new_patient: false, total_cost: total, duration: duration * 60 });
    }

    const mApp = path.match(/^\/appointments\/(\d+)$/);
    if (mApp && req.method === 'DELETE') {
      const r = db.journal.find((x) => x.id === Number(mApp[1]) && allowed.includes(x.branch_id));
      if (!r) return fail(404, 'Запись не найдена');
      const meta = r as JournalRecord & { cancelled_at?: string };
      if (r.rec_status === 0) return ok({ id: r.id, status: 0, calling_res: null, comment: str(q.comment) ?? null, cancelled_at: meta.cancelled_at ?? almatyNow(now()) });
      r.rec_status = 0;
      meta.cancelled_at = almatyNow(now());
      r.last_update_time = meta.cancelled_at;
      return ok({ id: r.id, status: 0, calling_res: num(q.calling_res) ?? null, comment: str(q.comment) ?? null, cancelled_at: meta.cancelled_at });
    }
    if (mApp && req.method === 'PATCH') {
      const r = db.journal.find((x) => x.id === Number(mApp[1]) && allowed.includes(x.branch_id));
      if (!r) return fail(404, 'Запись не найдена');
      if (r.rec_status === 0) return fail(409, 'Запись отменена, перенос невозможен');
      const master = num(b.master_id)!;
      const sids = csv(b.service_ids);
      const day = str(b.day)!;
      const old = { day: r.day, time_from: r.timefrom.slice(0, 5), master_id: r.master_id };
      r.rec_status = 0; // временно освобождаем собственный слот
      const { slots, duration } = slotsFor(r.branch_id, master, sids, day);
      r.rec_status = 1;
      const slot = slots.find((s) => s.from_time === String(b.time_from).slice(0, 5));
      if (!slot) return fail(409, 'Выбранное время уже занято');
      Object.assign(r, { day, timefrom: slot.from_time + ':00', timeto: slot.to_time + ':00', master_id: master, last_update_time: almatyNow(now()) });
      const total = sids.reduce((a, id) => a + Number(db.services.find((s) => s.id === id)?.cost ?? 0), 0);
      return ok({ id: r.id, day, time_from: slot.from_time, time_to: slot.to_time, master_id: master, patient_id: r.patient_id, duration: duration * 60, total_cost: total, updated_at: r.last_update_time, old });
    }

    // ---- ПРЕДЛАГАЕМЫЕ методы (нет в API v1.1) ----
    if (proposed && req.method === 'POST' && path === '/patient-seeing') {
      const br = num(b.branch_id)!;
      if (branchGuard(br)) return fail(403, 'Нет доступа к филиалу');
      const key = str(b.idempotency_key);
      const existing = db.seeing.find((s) => (s as { idempotency_key?: string }).idempotency_key === key && key);
      if (existing) return ok({ id: existing.id });
      const details = (b.details as { group_num: number; group_name: string; data: string }[]) ?? [];
      const ps = {
        id: ++db.seq, patient_id: num(b.patient_id)!, user_id: num(b.user_id)!, create_date: almatyNow(now()), status: 1, token: `ps${db.seq}`, branch_id: br,
        last_update_time: almatyNow(now()), details: details.map((d, i) => ({ detail_id: db.seq * 100 + i, ...d })), idempotency_key: key, record_id: num(b.record_id),
      };
      db.seeing.push(ps);
      return ok({ id: ps.id });
    }
    const mStatus = path.match(/^\/appointments\/(\d+)\/status$/);
    if (proposed && mStatus && req.method === 'PATCH') {
      const r = db.journal.find((x) => x.id === Number(mStatus[1]) && allowed.includes(x.branch_id));
      if (!r) return fail(404, 'Запись не найдена');
      const st = num(b.status);
      if (!st || ![1, 2, 3, 4, 5].includes(st)) return fail(422, 'Неверный статус');
      r.status = st;
      r.last_update_time = almatyNow(now());
      return ok({ id: r.id, status: st });
    }

    return fail(404, 'Метод не найден');
  };

  const transport: Transport = async (req) => {
    stats.requests++;
    const t = now();
    if (opts.enforceRateLimit && t - lastAt < 2000) {
      stats.rateLimitViolations++;
      lastAt = t;
      return fail(429, 'Превышен лимит: не более одного запроса в 2 секунды');
    }
    lastAt = t;
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    const token = opts.token ?? 'demo-subscriber-token';
    const allowed = tokens[token];
    if (!allowed) return fail(401, 'Неверный токен');
    if (!allowed.length) return fail(403, 'У абонента нет доступных филиалов');
    // глубокая копия: клиент не может изменить «базу» мутацией ответа
    return JSON.parse(JSON.stringify(handle(req, allowed)));
  };

  return { transport, stats, db };
}
