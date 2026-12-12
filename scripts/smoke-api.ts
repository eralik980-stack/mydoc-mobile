/// <reference types="node" />
// Проверка подключения к настоящему MyDoc API. Только чтение: ничего не создаёт и не меняет.
//   MYDOC_TOKEN=<токен абонента> node scripts/smoke-api.ts
// Без токена прогоняет те же шаги на демо-данных, чтобы было видно, что проверяется.
// Персональные данные пациентов не выводятся: только количества.
import { MyDocClient, fetchTransport } from '../src/core/mydoc/client.ts';
import { createFixtures } from '../src/core/mydoc/fixtures.ts';
import { createMockServer } from '../src/core/mydoc/mock-server.ts';
import { almatyToday } from '../src/core/time.ts';

const token = process.env.MYDOC_TOKEN;
const base = process.env.MYDOC_URL ?? 'https://api.my-doc.kz/api';
const transport = token ? fetchTransport(base, token) : createMockServer(createFixtures(almatyToday())).transport;
const api = new MyDocClient(transport, { minIntervalMs: token ? 2000 : 0 });
const day = almatyToday();

console.log(`MyDoc API smoke: ${token ? base : 'демо-данные (MYDOC_TOKEN не задан)'}; лимит 1 запрос / 2 с соблюдается очередью\n`);
let failed = 0;
async function step<T>(name: string, run: () => Promise<T>, show: (v: T) => string) {
  const t = Date.now();
  try {
    const v = await run();
    console.log(`  ✔ ${name.padEnd(34)} ${show(v)}  (${Date.now() - t} мс)`);
    return v;
  } catch (e) {
    failed++;
    console.log(`  ✖ ${name.padEnd(34)} ${(e as Error).message}`);
    return undefined;
  }
}

const branches = await step('GET /branches', () => api.branches(), (b) => `${b.length} филиал(ов), организаций по БИН: ${new Set(b.map((x) => x.bin)).size}`);
const branch = branches?.[0];
if (branch) {
  const id = branch.id;
  await step(`GET /bookingservices (филиал ${id})`, () => api.bookingServices(id), (s) => `${JSON.stringify(s).length} байт каталога записи`);
  await step(`GET /users (филиал ${id})`, () => api.users({ branch_id: id, limit: 100 }), (u) => `${u.length} сотрудник(ов)`);
  await step(`GET /journal (филиал ${id}, ${day})`, () => api.journal({ branch_id: id, day }), (j) => `${j.length} запис(ей) на сегодня`);
  await step(`GET /patient-seeing (филиал ${id})`, () => api.patientSeeing({ branch_id: id, limit: 5 }), (p) => `${p.length} протокол(ов) получено`);
}
console.log(`\n${failed ? `Ошибок: ${failed}` : 'Все шаги прошли'}; запросов в API: ${api.requestsSent}`);
process.exit(failed ? 1 : 0);
