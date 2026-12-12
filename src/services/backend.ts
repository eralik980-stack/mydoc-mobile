// Единая точка доступа приложения к данным.
// EXPO_PUBLIC_GATEWAY_URL задан → HTTP-шлюз (токен MyDoc остаётся на сервере).
// Не задан → демо-режим: тот же код шлюза работает внутри приложения поверх мока MyDoc API.
import { MyDocClient } from '@/core/mydoc/client';
import { createFixtures } from '@/core/mydoc/fixtures';
import { createMockServer } from '@/core/mydoc/mock-server';
import { Gateway } from '@/core/gateway/gateway';
import { DemoAuthProvider } from '@/core/gateway/auth';
import { almatyToday } from '@/core/time';

type G = Gateway;
type Tail<F> = F extends (token: string, ...rest: infer R) => infer Ret ? (...rest: R) => Promise<Awaited<Ret>> : never;

export type Api = {
  [K in 'me' | 'switchRole' | 'logout' | 'patientClinics' | 'doctorClinics' | 'bookingServices' | 'bookingStaff' | 'availability' | 'book' | 'myAppointments' | 'cancel' | 'reschedule' | 'rescheduleOptions' | 'myVisit' | 'myPayments' | 'schedule' | 'patientCard' | 'templates' | 'templateFor' | 'setVisitStatus' | 'saveProtocol']: Tail<G[K]>;
};

export const GATEWAY_URL = process.env.EXPO_PUBLIC_GATEWAY_URL;
export const MODE: 'demo' | 'gateway' = GATEWAY_URL ? 'gateway' : 'demo';

let embedded: Gateway | null = null;
function local() {
  if (!embedded) {
    const mock = createMockServer(createFixtures(almatyToday()), { latencyMs: 25 });
    embedded = new Gateway(new MyDocClient(mock.transport, { minIntervalMs: 0 }), new DemoAuthProvider());
  }
  return embedded;
}

async function rpc(method: string, token: string | null, args: unknown[]) {
  const res = await fetch(`${GATEWAY_URL}/rpc/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ args }),
  }).catch(() => {
    throw Object.assign(new Error('Нет соединения с сервером. Проверьте интернет.'), { code: 'network' });
  });
  const json = await res.json().catch(() => null);
  if (!json?.ok) throw Object.assign(new Error(json?.error?.message ?? `Ошибка сервера (${res.status})`), json?.error ?? {});
  return json.result;
}

function call(method: string, token: string | null, args: unknown[]) {
  if (MODE === 'gateway') return rpc(method, token, args);
  const g = local() as unknown as Record<string, (...a: unknown[]) => unknown>;
  return Promise.resolve().then(() => (token === null ? g[method](...args) : g[method](token, ...args)));
}

export const auth = {
  login: (phone: string, password: string) => call('login', null, [phone, password]) as ReturnType<G['login']>,
  requestOtp: (phone: string) => call('requestOtp', null, [phone]) as ReturnType<G['requestOtp']>,
  loginOtp: (phone: string, code: string) => call('loginOtp', null, [phone, code]) as ReturnType<G['loginOtp']>,
};

export function apiFor(token: string): Api {
  return new Proxy({} as Api, {
    get: (_t, method: string) => (...args: unknown[]) => call(method, token, args),
  });
}
