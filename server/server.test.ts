/// <reference types="node" />
// Тесты HTTP-шлюза поверх настоящего сокета: node --test server/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { MyDocClient } from '../src/core/mydoc/client.ts';
import { createFixtures } from '../src/core/mydoc/fixtures.ts';
import { createMockServer } from '../src/core/mydoc/mock-server.ts';
import { Gateway } from '../src/core/gateway/gateway.ts';
import { DemoAuthProvider } from '../src/core/gateway/auth.ts';
import { almatyToday } from '../src/core/time.ts';
import { createGatewayServer } from './app.ts';

const NOW = Date.parse('2026-12-14T03:00:00Z');
const gw = new Gateway(
  new MyDocClient(createMockServer(createFixtures(almatyToday(NOW)), { now: () => NOW }).transport, { minIntervalMs: 0 }),
  new DemoAuthProvider(() => NOW),
  () => NOW,
);
const server = createGatewayServer(gw, { mode: 'demo' });
let base = '';
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const rpc = async (method: string, args: unknown[] = [], token?: string) => {
  const res = await fetch(`${base}/rpc/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
    body: JSON.stringify({ args }),
  });
  return { status: res.status, body: (await res.json()) as { ok: boolean; result?: any; error?: { code?: string; message: string } }, headers: res.headers };
};

test('HTTP: health отвечает и показывает режим', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { mode: string }).mode, 'demo');
});

test('HTTP: без сессии закрытые методы дают 401, неверный пароль — 401', async () => {
  assert.equal((await rpc('myAppointments')).status, 401);
  assert.equal((await rpc('login', ['77010000003', 'nope'])).status, 401);
});

test('HTTP: внутренние методы шлюза недоступны снаружи (белый список)', async () => {
  for (const m of ['cached', 'openSession', 'constructor', 'linkPatientCards']) assert.equal((await rpc(m)).status, 404, m);
  assert.equal((await fetch(`${base}/rpc/login`)).status, 404); // только POST
});

test('HTTP: пациент входит и видит свои записи; ответы не кэшируются', async () => {
  const login = await rpc('login', ['+7 701 000 00 01', 'demo1234']);
  assert.equal(login.status, 200);
  const token = login.body.result.token as string;
  const appts = await rpc('myAppointments', [], token);
  assert.equal(appts.status, 200);
  assert.ok(appts.body.result.upcoming.length > 0);
  assert.equal(appts.headers.get('cache-control'), 'no-store');
});

test('HTTP: пациент не может вызвать методы врача — 403', async () => {
  const { body } = await rpc('login', ['77010000001', 'demo1234']);
  const r = await rpc('schedule', [1, '2026-12-14'], body.result.token);
  assert.equal(r.status, 403);
});

test('HTTP: битый JSON — 400, слишком большой запрос — 413', async () => {
  const bad = await fetch(`${base}/rpc/login`, { method: 'POST', body: '{oops' });
  assert.equal(bad.status, 400);
  const big = await fetch(`${base}/rpc/login`, { method: 'POST', body: JSON.stringify({ args: ['x'.repeat(70_000)] }) }).catch(() => null);
  assert.ok(!big || big.status === 413);
});
