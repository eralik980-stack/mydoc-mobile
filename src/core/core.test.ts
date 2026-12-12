/// <reference types="node" />
// Тесты ядра: node --test src/core  (Node ≥ 23 запускает TypeScript без сборки)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MyDocClient, MyDocError, fetchTransport } from './mydoc/client.ts';
import { createFixtures } from './mydoc/fixtures.ts';
import { createMockServer } from './mydoc/mock-server.ts';
import { Gateway, AccessError } from './gateway/gateway.ts';
import { DemoAuthProvider, normalizePhone } from './gateway/auth.ts';
import { TEMPLATES, validateProtocol, toSeeingDetails } from './gateway/templates.ts';
import { almatyToday, addDays } from './time.ts';

const NOW = Date.parse('2026-12-14T03:00:00Z'); // 08:00 по Алматы, понедельник
const TODAY = almatyToday(NOW);

function setup(opts: { token?: string; proposed?: boolean } = {}) {
  const db = createFixtures(TODAY);
  const mock = createMockServer(db, { now: () => NOW, token: opts.token, proposedEndpoints: opts.proposed });
  const api = new MyDocClient(mock.transport, { minIntervalMs: 0 });
  const gw = new Gateway(api, new DemoAuthProvider(() => NOW), () => NOW);
  return { db, mock, api, gw };
}

// ---------- клиент API ----------
test('очередь соблюдает лимит MyDoc: не чаще 1 запроса в 2 секунды', async () => {
  let clock = 0;
  const sent: number[] = [];
  const client = new MyDocClient(
    async () => {
      sent.push(clock);
      return { status: 200, json: { IsSuccess: true, Error: null, Data: [] } };
    },
    { now: () => clock, sleep: async (ms) => void (clock += ms) },
  );
  await Promise.all([client.branches(), client.branches(), client.branches(), client.branches()]);
  assert.equal(sent.length, 4);
  for (let i = 1; i < sent.length; i++) assert.ok(sent[i] - sent[i - 1] >= 2000, `интервал ${sent[i] - sent[i - 1]} мс`);
});

test('с реальным ограничением мока клиент не получает ни одного отказа по лимиту', async () => {
  let clock = 0;
  const db = createFixtures(TODAY);
  const mock = createMockServer(db, { now: () => clock, enforceRateLimit: true });
  const client = new MyDocClient(mock.transport, { now: () => clock, sleep: async (ms) => void (clock += ms) });
  await Promise.all([client.branches(), client.services({ branch_id: 1 }), client.users({ branch_id: 2 })]);
  assert.equal(mock.stats.rateLimitViolations, 0);
});

test('конверт IsSuccess=false превращается в понятную ошибку', async () => {
  const { api } = setup();
  await assert.rejects(api.bookingServices(999), (e: MyDocError) => e.status === 403 && /Нет доступа/.test(e.message));
});

test('GET повторяется при обрыве сети, POST — нет', async () => {
  let calls = 0;
  const flaky = new MyDocClient(
    async (req) => {
      calls++;
      if (calls === 1) throw new MyDocError('сеть', 0, true);
      return { status: 200, json: { IsSuccess: true, Error: null, Data: req.method === 'GET' ? [] : { id: 1 } } };
    },
    { minIntervalMs: 0 },
  );
  await flaky.branches();
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(flaky.cancelAppointment(1, 1));
  assert.equal(calls, 1);
});

test('fetchTransport шлёт токен без префикса Bearer (как в документации MyDoc)', async () => {
  const orig = globalThis.fetch;
  let auth = '';
  let url = '';
  globalThis.fetch = (async (u: URL, init: RequestInit) => {
    url = String(u);
    auth = (init.headers as Record<string, string>).Authorization;
    return new Response(JSON.stringify({ IsSuccess: true, Error: null, Data: [] }));
  }) as typeof fetch;
  try {
    await new MyDocClient(fetchTransport('https://api.my-doc.kz/api', 'TKN'), { minIntervalMs: 0 }).branches({ limit: 5 });
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal(auth, 'TKN');
  assert.equal(url, 'https://api.my-doc.kz/api/branches?limit=5');
});

// ---------- авторизация и роли ----------
test('вход пациента по телефону WhatsApp и паролю; телефон в любом формате', async () => {
  const { gw } = setup();
  const s = await gw.login('+7 (701) 000-00-01', 'demo1234');
  assert.deepEqual(s.roles, ['patient']);
  assert.equal(normalizePhone('8 701 000 00 01'), '77010000001');
  await assert.rejects(gw.login('77010000001', 'wrong'), AccessError);
});

test('ТЗ 2.4: карточки связываются по ИИН; ребёнок на том же телефоне не попадает в кабинет', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const ids = s.patient!.cards.map((c) => c.patientId).sort();
  assert.deepEqual(ids, [5001, 5002, 5003]);
  assert.equal(s.patient!.skippedCards, 1); // Иванова Алия, другой ИИН
});

test('ТЗ 2.2: вход врача по одноразовому коду; код одноразовый', async () => {
  const { gw } = setup();
  const { demoCode } = await gw.requestOtp('77010000003');
  assert.ok(demoCode);
  await assert.rejects(gw.loginOtp('77010000003', '000000'), AccessError);
  const s = await gw.loginOtp('77010000003', demoCode!);
  assert.deepEqual(s.roles, ['doctor']);
  await assert.rejects(gw.loginOtp('77010000003', demoCode!), AccessError);
  await assert.rejects(gw.requestOtp('77010000001'), AccessError); // пациент — не врач
});

test('ТЗ 2.3: две роли; в роли пациента нельзя вызвать методы врача и наоборот', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000002', 'demo1234');
  assert.deepEqual(s.roles.sort(), ['doctor', 'patient']);
  gw.switchRole(s.token, 'patient');
  await assert.rejects(gw.schedule(s.token, 1, TODAY), (e: AccessError) => e.code === 'forbidden');
  gw.switchRole(s.token, 'doctor');
  await assert.rejects(gw.myAppointments(s.token), (e: AccessError) => e.code === 'forbidden');
});

test('без сессии или с чужим токеном — 401', async () => {
  const { gw } = setup();
  await assert.rejects(gw.myAppointments('nope'), (e: AccessError) => e.code === 'unauthorized');
});

// ---------- несколько клиник (ТЗ 11.3) ----------
test('ТЗ 11.3: врач видит только свои клиники и филиалы', async () => {
  const { gw } = setup();
  const kim = await gw.login('77010000003', 'demo1234');
  const clinics = await gw.doctorClinics(kim.token);
  assert.deepEqual(clinics.map((c) => c.title), ['Шипагер']);
  assert.deepEqual(clinics[0].branches.map((b) => b.id).sort(), [1, 3]);
  await assert.rejects(gw.schedule(kim.token, 2, TODAY), (e: AccessError) => e.code === 'forbidden');
});

test('ТЗ 11.3: у врача в двух клиниках разные расписания и услуги', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000002', 'demo1234');
  gw.switchRole(s.token, 'doctor');
  const clinics = await gw.doctorClinics(s.token);
  assert.equal(clinics.length, 2);
  // понедельник — в «Шипагер», вторник — в «Нұр Медикал»
  const mon = await gw.schedule(s.token, 1, TODAY);
  const tue = await gw.schedule(s.token, 2, addDays(TODAY, 1));
  assert.ok(mon.appointments.length > 0 && tue.appointments.length > 0);
  assert.ok(mon.appointments.every((a) => a.branchId === 1));
  assert.ok(tue.appointments.every((a) => a.branchId === 2));
  const svc1 = new Set(mon.appointments.flatMap((a) => a.services.map((x) => x.id)));
  const svc2 = new Set(tue.appointments.flatMap((a) => a.services.map((x) => x.id)));
  assert.ok([...svc1].every((id) => !svc2.has(id)));
});

test('ТЗ 11.3: платежи пациента раздельны по клиникам и не смешиваются', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const pays = await gw.myPayments(s.token);
  const shipager = pays.find((p) => p.branchId === 1)!;
  const nur = pays.find((p) => p.branchId === 2)!;
  assert.equal(shipager.total, 8000 + 12000 + 3000);
  assert.equal(nur.total, 15000);
  assert.ok(pays.every((p) => p.items.every((i) => i.money > 0)));
});

test('врач не открывает карточку пациента, который к нему не записан', async () => {
  const { gw } = setup();
  const kim = await gw.login('77010000003', 'demo1234');
  // Петров записан к терапевту, не к Киму
  await assert.rejects(gw.patientCard(kim.token, 1, 5021), (e: AccessError) => e.code === 'forbidden');
});

test('токен абонента без филиалов → 403 от API', async () => {
  const db = createFixtures(TODAY);
  const mock = createMockServer(db, { tokens: { empty: [] }, token: 'empty' });
  await assert.rejects(new MyDocClient(mock.transport, { minIntervalMs: 0 }).branches(), (e: MyDocError) => e.status === 403);
});

// ---------- сценарий пациента (ТЗ 11.1) ----------
test('ТЗ 11.1: запись к врачу → видна в предстоящих → перенос → отмена', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const before = (await gw.myAppointments(s.token)).upcoming.length;
  const svc = (await gw.bookingServices(s.token, 1)).services.find((x) => x.id === 1001)!;
  const staff = await gw.bookingStaff(s.token, 1, svc.id);
  assert.ok(staff.length);
  const av = await gw.availability(s.token, 1, svc.id, staff[0].id);
  assert.ok(av.slots.length);
  const slot = av.slots[0];
  const created = await gw.book(s.token, { branchId: 1, serviceId: svc.id, staffId: staff[0].id, day: av.date, time: slot.from_time, idempotencyKey: 'k1' });
  const after = await gw.myAppointments(s.token);
  assert.equal(after.upcoming.length, before + 1);
  assert.ok(after.upcoming.some((a) => a.id === created.id && a.clinic === 'Шипагер'));

  const opts = await gw.rescheduleOptions(s.token, created.id, av.date);
  const other = opts.slots.find((x) => x.from_time !== slot.from_time)!;
  const moved = await gw.reschedule(s.token, created.id, av.date, other.from_time);
  assert.equal(moved.old.time_from, slot.from_time);

  await gw.cancel(s.token, created.id);
  const final = await gw.myAppointments(s.token);
  assert.ok(!final.upcoming.some((a) => a.id === created.id));
});

test('ТЗ 9.2: двойной тап «Записаться» не создаёт две записи', async () => {
  const { gw, db } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const av = await gw.availability(s.token, 1, 1001, 101);
  const p = { branchId: 1, serviceId: 1001, staffId: 101, day: av.date, time: av.slots[0].from_time, idempotencyKey: 'same-key' };
  const n = db.journal.length;
  const [a, b] = await Promise.all([gw.book(s.token, p), gw.book(s.token, p)]);
  assert.equal(a.id, b.id);
  assert.equal(db.journal.length, n + 1);
});

test('занятый слот → понятная ошибка «время уже занято»', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const av = await gw.availability(s.token, 1, 1001, 101);
  const p = { branchId: 1, serviceId: 1001, staffId: 101, day: av.date, time: av.slots[0].from_time };
  await gw.book(s.token, { ...p, idempotencyKey: 'a' });
  await assert.rejects(gw.book(s.token, { ...p, idempotencyKey: 'b' }), /уже занято/);
});

test('предстоящие не включают отменённые записи; история содержит протоколы', async () => {
  const { gw } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const { upcoming, past } = await gw.myAppointments(s.token);
  assert.ok(upcoming.every((a) => a.active));
  assert.equal(past.length, 3);
  const withProtocol = past.filter((p) => p.seeingId);
  assert.equal(withProtocol.length, 3);
  const v = await gw.myVisit(s.token, withProtocol[0].seeingId!);
  assert.ok(v.groups.length > 2);
});

test('пациент не может открыть чужой протокол по id', async () => {
  const { gw, db } = setup();
  const s = await gw.login('77010000001', 'demo1234');
  const foreign = db.seeing.find((x) => x.patient_id === 5021)!;
  await assert.rejects(gw.myVisit(s.token, foreign.id), (e: AccessError) => e.code === 'forbidden');
});

// ---------- сценарий врача (ТЗ 11.2) ----------
test('ТЗ 11.2: врач открывает запись → карточку с историей → заполняет шаблон → протокол сохранён в MyDoc', async () => {
  const { gw, db } = setup();
  const s = await gw.login('77010000002', 'demo1234');
  gw.switchRole(s.token, 'doctor');
  const day = await gw.schedule(s.token, 1, TODAY);
  const appt = day.appointments.find((a) => a.patientId === 5021)!;
  const card = await gw.patientCard(s.token, 1, appt.patientId);
  assert.ok(card.visits.some((v) => v.groups.some((g) => g.name === 'Диагноз (МКБ-10)')));
  const t = gw.templateFor(s.token, appt.services[0].id);
  assert.equal(t.id, 'therapist-consult');
  await assert.rejects(
    gw.saveProtocol(s.token, { branchId: 1, recordId: appt.id, templateId: t.id, values: { complaints: 'Головная боль' }, idempotencyKey: 'p1' }),
    (e: AccessError) => e.code === 'validation' && !!e.fields?.diagnosis,
  );
  const values = { complaints: 'Головная боль', status: 'Удовлетворительное', bp: '140/90', diagnosis: 'I10 Эссенциальная гипертензия' };
  const saved = await gw.saveProtocol(s.token, { branchId: 1, recordId: appt.id, templateId: t.id, values, idempotencyKey: 'p1' });
  const again = await gw.saveProtocol(s.token, { branchId: 1, recordId: appt.id, templateId: t.id, values, idempotencyKey: 'p1' });
  assert.equal(saved.id, again.id);
  const stored = db.seeing.find((x) => x.id === saved.id)!;
  assert.equal(stored.patient_id, 5021);
  assert.equal(stored.details.find((d) => d.group_name === 'Диагноз (МКБ-10)')!.data, 'I10 Эссенциальная гипертензия');
  assert.equal(db.journal.find((r) => r.id === appt.id)!.status, 2);
  const card2 = await gw.patientCard(s.token, 1, appt.patientId);
  assert.equal(card2.visits.length, card.visits.length + 1);
});

test('настоящий API v1.1 не имеет метода сохранения протокола — ошибка видна, а не теряется молча', async () => {
  const { gw } = setup({ proposed: false });
  const s = await gw.login('77010000002', 'demo1234');
  gw.switchRole(s.token, 'doctor');
  const appt = (await gw.schedule(s.token, 1, TODAY)).appointments[0];
  const t = gw.templateFor(s.token, appt.services[0].id);
  const values = Object.fromEntries(t.fields.map((f) => [f.key, f.kind === 'icd10' ? 'J06.9 ОРВИ' : f.kind === 'pressure' ? '120/80' : 'текст']));
  await assert.rejects(gw.saveProtocol(s.token, { branchId: 1, recordId: appt.id, templateId: t.id, values, idempotencyKey: 'x' }), /Метод не найден/);
});

test('шаблоны: проверка МКБ-10 и давления, порядок групп как в patient-seeing', () => {
  const t = TEMPLATES.find((x) => x.id === 'therapist-consult')!;
  const errs = validateProtocol(t, { complaints: 'x', status: 'x', bp: '12080', diagnosis: 'гипертония' });
  assert.ok(errs.bp && errs.diagnosis);
  const rows = toSeeingDetails(t, { complaints: 'a', diagnosis: 'I10 Гипертензия' });
  assert.equal(rows[0].group_name, 'Шаблон');
  assert.deepEqual(rows.map((r) => r.group_num), [...rows.map((r) => r.group_num)].sort((a, b) => a - b));
});

// ---------- защита входа ----------
test('перебор пароля: после 5 ошибок номер блокируется на 15 минут, потом вход снова работает', async () => {
  let clock = NOW;
  const db = createFixtures(TODAY);
  const mock = createMockServer(db, { now: () => clock });
  const gw = new Gateway(new MyDocClient(mock.transport, { minIntervalMs: 0 }), new DemoAuthProvider(() => clock), () => clock);
  for (let i = 0; i < 5; i++) await assert.rejects(gw.login('77010000001', 'wrong'), /Неверный номер или пароль/);
  // даже верный пароль не принимается, пока действует блокировка
  await assert.rejects(gw.login('+7 701 000 00 01', 'demo1234'), /Слишком много неудачных попыток/);
  clock += 15 * 60_000 + 1;
  const s = await gw.login('77010000001', 'demo1234');
  assert.ok(s.token);
});

// ---------- нагрузка на лимит API ----------
test('прогрев справочников: новый пациент стоит 2 запроса + 2 на каждую карточку, повторное открытие — 0', async () => {
  const { gw, api } = setup();
  const w = await gw.warmup();
  assert.equal(w.branches, 3);
  const a = api.requestsSent;
  const s = await gw.login('77010000001', 'demo1234');
  await gw.patientClinics(s.token);
  await gw.myAppointments(s.token);
  const cold = api.requestsSent - a;
  assert.ok(cold <= 8, `новый пациент: ${cold} запросов`);
  const b = api.requestsSent;
  await gw.patientClinics(s.token);
  await gw.myAppointments(s.token);
  assert.equal(api.requestsSent - b, 0);
});
