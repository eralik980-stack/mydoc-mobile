/// <reference types="node" />
// HTTP-обёртка шлюза: RPC POST /rpc/<метод>, GET /health. Отдельно от index.ts, чтобы тестировать без сети.
import { createServer, type Server } from 'node:http';
import { Gateway, describeError } from '../src/core/gateway/gateway.ts';

// Белый список: наружу доступно только то, что нужно приложению. Внутренние методы шлюза недоступны.
export const PUBLIC = new Set(['login', 'requestOtp', 'loginOtp']);
export const METHODS = new Set([
  ...PUBLIC, 'me', 'switchRole', 'logout', 'patientClinics', 'doctorClinics', 'bookingServices', 'bookingStaff', 'availability', 'book', 'myAppointments',
  'cancel', 'reschedule', 'rescheduleOptions', 'myVisit', 'myPayments', 'schedule', 'patientCard', 'templates', 'templateFor', 'setVisitStatus', 'saveProtocol',
]);

const STATUS: Record<string, number> = { unauthorized: 401, forbidden: 403, validation: 422, conflict: 409, network: 502, api: 400 };
const MAX_BODY = 64 * 1024;

export function createGatewayServer(gw: Gateway, opts: { mode: string; allowOrigin?: string }): Server {
  return createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', opts.allowOrigin ?? '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Cache-Control', 'no-store'); // медицинские данные не кэшируются прокси и браузером
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'OPTIONS') return res.end();
    if (req.method === 'GET' && req.url === '/health') return res.end(JSON.stringify({ ok: true, mode: opts.mode, apiRequests: gw.apiRequests }));
    const m = req.url?.match(/^\/rpc\/(\w+)$/);
    if (!m || req.method !== 'POST' || !METHODS.has(m[1])) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ ok: false, error: { code: 'not_found', message: 'Метод не найден' } }));
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > MAX_BODY) {
        res.statusCode = 413;
        return res.end(JSON.stringify({ ok: false, error: { code: 'too_large', message: 'Слишком большой запрос' } }));
      }
    }
    try {
      let args: unknown[];
      try {
        const parsed = JSON.parse(body || '{}');
        args = Array.isArray(parsed.args) ? parsed.args : [];
      } catch {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: { code: 'bad_request', message: 'Некорректный JSON' } }));
      }
      const session = (req.headers.authorization ?? '').replace(/^Bearer /, '');
      const fn = (gw as unknown as Record<string, (...a: unknown[]) => unknown>)[m[1]];
      const result = await (PUBLIC.has(m[1]) ? fn.apply(gw, args) : fn.apply(gw, [session, ...args]));
      res.end(JSON.stringify({ ok: true, result: result ?? null }));
    } catch (e) {
      const d = describeError(e);
      res.statusCode = STATUS[d.code ?? ''] ?? 500;
      if (res.statusCode === 500) {
        console.error(`[rpc ${m[1]}]`, e); // подробности — только в лог сервера, клиенту — общее сообщение
        return res.end(JSON.stringify({ ok: false, error: { code: 'internal', message: 'Внутренняя ошибка шлюза' } }));
      }
      res.end(JSON.stringify({ ok: false, error: d }));
    }
  });
}
