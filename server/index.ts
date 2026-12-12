/// <reference types="node" />
// HTTP-шлюз (BFF) для продакшена: node server/index.ts
// MYDOC_TOKEN задан → работает с настоящим https://api.my-doc.kz/api, иначе — с демо-данными.
// Приложение подключается к нему через EXPO_PUBLIC_GATEWAY_URL.
import { createServer } from 'node:http';
import { MyDocClient, fetchTransport } from '../src/core/mydoc/client.ts';
import { createFixtures } from '../src/core/mydoc/fixtures.ts';
import { createMockServer } from '../src/core/mydoc/mock-server.ts';
import { Gateway, describeError } from '../src/core/gateway/gateway.ts';
import { DemoAuthProvider } from '../src/core/gateway/auth.ts';
import { almatyToday } from '../src/core/time.ts';

const PORT = Number(process.env.PORT ?? 8787);
const token = process.env.MYDOC_TOKEN;
const transport = token
  ? fetchTransport(process.env.MYDOC_URL ?? 'https://api.my-doc.kz/api', token)
  : createMockServer(createFixtures(almatyToday())).transport;
const api = new MyDocClient(transport, { minIntervalMs: token ? 2000 : 0 });
const gw = new Gateway(api, new DemoAuthProvider());

// Белый список методов: наружу торчит только то, что нужно приложению.
const PUBLIC = new Set(['login', 'requestOtp', 'loginOtp']);
const METHODS = new Set([
  ...PUBLIC, 'me', 'switchRole', 'logout', 'patientClinics', 'doctorClinics', 'bookingServices', 'bookingStaff', 'availability', 'book', 'myAppointments',
  'cancel', 'reschedule', 'rescheduleOptions', 'myVisit', 'myPayments', 'schedule', 'patientCard', 'templates', 'templateFor', 'setVisitStatus', 'saveProtocol',
]);

const STATUS: Record<string, number> = { unauthorized: 401, forbidden: 403, validation: 422, conflict: 409, network: 502, api: 400 };

createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.end();
  const m = req.url?.match(/^\/rpc\/(\w+)$/);
  if (req.method === 'GET' && req.url === '/health') return res.end(JSON.stringify({ ok: true, mode: token ? 'mydoc' : 'demo', apiRequests: gw.apiRequests }));
  if (!m || req.method !== 'POST' || !METHODS.has(m[1])) {
    res.statusCode = 404;
    return res.end(JSON.stringify({ error: 'not found' }));
  }
  let body = '';
  for await (const chunk of req) body += chunk;
  try {
    const args: unknown[] = JSON.parse(body || '{}').args ?? [];
    const session = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const fn = (gw as unknown as Record<string, (...a: unknown[]) => unknown>)[m[1]];
    const result = await (PUBLIC.has(m[1]) ? fn.apply(gw, args) : fn.apply(gw, [session, ...args]));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: true, result: result ?? null }));
  } catch (e) {
    const d = describeError(e);
    res.statusCode = STATUS[d.code ?? ''] ?? 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: d }));
  }
}).listen(PORT, () => console.log(`MyDoc gateway on :${PORT} (${token ? 'MyDoc API' : 'demo data'})`));
