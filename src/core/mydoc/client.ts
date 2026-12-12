// Клиент существующего MyDoc API.
// - Лимит API: не более 1 запроса в 2 секунды на токен → все запросы идут через одну FIFO-очередь.
// - Ответ всегда в конверте {IsSuccess, Error, Data}; ошибки превращаются в MyDocError.
// - GET повторяются при сетевой ошибке/5xx; POST/PATCH/DELETE — нет (повтор только с ключом идемпотентности выше по стеку).

import type {
  Envelope,
  Branch,
  Patient,
  Service,
  ServiceCategory,
  BookingServices,
  BookingStaff,
  BookingAvailability,
  JournalRecord,
  PatientSeeing,
  JournalPayment,
  PaymentCheck,
  User,
  Position,
  UserPosition,
  WorkTime,
  CreatedAppointment,
  CancelledAppointment,
  MovedAppointment,
  CursorPagination,
} from './types.ts';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
export type Query = Record<string, string | number | undefined | null>;
export type TransportRequest = { method: HttpMethod; path: string; query?: Query; body?: Record<string, unknown> };
export type TransportResponse = { status: number; json: unknown };
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export class MyDocError extends Error {
  status: number;
  /** true — сеть/таймаут/5xx: можно повторить безопасный запрос */
  retryable: boolean;
  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.name = 'MyDocError';
    this.status = status;
    this.retryable = retryable;
  }
}

/** Транспорт для настоящего API. Токен абонента передаётся в Authorization без префикса Bearer. */
export function fetchTransport(baseUrl: string, token: string, timeoutMs = 15000): Transport {
  return async ({ method, path, query, body }) => {
    const url = new URL(baseUrl.replace(/\/$/, '') + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: { Authorization: token, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json };
    } catch (e) {
      throw new MyDocError(`Нет связи с MyDoc: ${(e as Error).message}`, 0, true);
    } finally {
      clearTimeout(timer);
    }
  };
}

type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export type ClientOptions = {
  /** Минимальный интервал между запросами, мс. У MyDoc — 2000. */
  minIntervalMs?: number;
  /** Сколько раз повторять безопасный GET при сетевой ошибке. */
  getRetries?: number;
  now?: () => number;
  sleep?: Sleep;
};

export class MyDocClient {
  private transport: Transport;
  private minIntervalMs: number;
  private getRetries: number;
  private now: () => number;
  private sleep: Sleep;
  private chain: Promise<unknown> = Promise.resolve();
  private lastSentAt = -Infinity;
  /** Счётчик реальных обращений к API — для тестов и для экрана «о системе». */
  requestsSent = 0;

  constructor(transport: Transport, opts: ClientOptions = {}) {
    this.transport = transport;
    this.minIntervalMs = opts.minIntervalMs ?? 2000;
    this.getRetries = opts.getRetries ?? 2;
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? realSleep;
  }

  /** Все запросы строго по очереди, с паузой minIntervalMs между отправками. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = async () => {
      const wait = this.lastSentAt + this.minIntervalMs - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastSentAt = this.now();
      this.requestsSent++;
      return fn();
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  async request<T>(req: TransportRequest): Promise<{ data: T; pagination: Envelope<T>['Pagination'] }> {
    const attempts = req.method === 'GET' ? this.getRetries + 1 : 1;
    let lastErr: MyDocError | null = null;
    for (let i = 0; i < attempts; i++) {
      try {
        return await this.enqueue(() => this.once<T>(req));
      } catch (e) {
        lastErr = e instanceof MyDocError ? e : new MyDocError(String(e), 0, true);
        if (!lastErr.retryable) throw lastErr;
      }
    }
    throw lastErr!;
  }

  private async once<T>(req: TransportRequest) {
    const res = await this.transport(req);
    const env = res.json as Envelope<T> | null;
    if (res.status >= 500) throw new MyDocError(env?.Error ?? `Ошибка сервера MyDoc (${res.status})`, res.status, true);
    if (!env || typeof env !== 'object' || !('IsSuccess' in env)) throw new MyDocError(`Неожиданный ответ MyDoc (${res.status})`, res.status, false);
    if (!env.IsSuccess) throw new MyDocError(env.Error ?? 'Ошибка MyDoc', res.status, false);
    return { data: env.Data as T, pagination: env.Pagination };
  }

  private async get<T>(path: string, query?: Query) {
    return (await this.request<T>({ method: 'GET', path, query })).data;
  }

  /** Обходит курсорную пагинацию до конца (или до maxPages). */
  private async getAllCursor<T>(path: string, query: Query, maxPages = 20): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const { data, pagination } = await this.request<T[]>({ method: 'GET', path, query: { ...query, cursor, limit: 100 } });
      out.push(...(data ?? []));
      const p = pagination as CursorPagination | null | undefined;
      if (!p?.HasMore || !p.NextCursor) break;
      cursor = p.NextCursor;
    }
    return out;
  }

  // --- справочники ---
  branches(q: Query = {}) { return this.get<Branch[]>('/branches', q); }
  services(q: Query) { return this.get<Service[]>('/services', q); }
  serviceCategories(q: Query) { return this.get<ServiceCategory[]>('/servicecategories', q); }
  users(q: Query) { return this.get<User[]>('/users', q); }
  positions(q: Query) { return this.get<Position[]>('/positions', q); }
  userPositions(q: Query) { return this.get<UserPosition[]>('/userpositions', q); }
  worktime(q: Query) { return this.get<WorkTime[]>('/worktime', q); }

  // --- пациенты ---
  patients(q: Query) { return this.getAllCursor<Patient>('/patients', q); }

  // --- онлайн-запись ---
  bookingServices(branch_id: number) { return this.get<BookingServices>('/bookingservices', { branch_id }); }
  bookingStaff(branch_id: number, service_ids: number[]) { return this.get<BookingStaff[]>('/bookingstaff', { branch_id, service_ids: service_ids.join(',') }); }
  bookingAvailability(branch_id: number, service_ids: number[], staff_id: number, datetime?: string) {
    return this.get<BookingAvailability>('/bookingavailability', { branch_id, service_ids: service_ids.join(','), staff_id, datetime });
  }

  // --- журнал записей, приёмы, платежи ---
  journal(q: Query) { return this.getAllCursor<JournalRecord>('/journal', q); }
  patientSeeing(q: Query) { return this.getAllCursor<PatientSeeing>('/patient-seeing', q); }
  journalPayments(q: Query) { return this.getAllCursor<JournalPayment>('/journalpayments', q); }
  paymentChecks(q: Query) { return this.get<PaymentCheck[]>('/paymentchecks', q); }

  // --- запись: создать / перенести / отменить ---
  createAppointment(body: {
    branch_id: number;
    master_id: number;
    service_ids: number[];
    day: string;
    time_from: string;
    country_id: number;
    source: number;
    cl_id: number;
  }) {
    return this.request<CreatedAppointment>({ method: 'POST', path: '/appointments', body: { ...body, service_ids: body.service_ids.join(',') } }).then((r) => r.data);
  }
  moveAppointment(id: number, body: { day: string; time_from: string; master_id: number; service_ids: number[] }) {
    return this.request<MovedAppointment>({ method: 'PATCH', path: `/appointments/${id}`, body: { ...body, service_ids: body.service_ids.join(',') } }).then((r) => r.data);
  }
  cancelAppointment(id: number, branch_id: number, comment?: string) {
    return this.request<CancelledAppointment>({ method: 'DELETE', path: `/appointments/${id}`, query: { branch_id, comment } }).then((r) => r.data);
  }

  // --- ПРЕДЛАГАЕМЫЕ методы: в API v1.1 их нет (см. docs/API_GAPS.md). Мок реализует их, настоящий API ответит 404. ---
  /** Сохранить заполненный протокол приёма. Формат повторяет GET /patient-seeing.details. */
  saveProtocol(body: { branch_id: number; patient_id: number; user_id: number; record_id: number; template_id: string; details: { group_num: number; group_name: string; data: string }[]; idempotency_key: string }) {
    return this.request<{ id: number }>({ method: 'POST', path: '/patient-seeing', body }).then((r) => r.data);
  }
  /** Сменить статус записи (пришёл / не пришёл / подтверждён). */
  setAppointmentStatus(id: number, branch_id: number, status: number) {
    return this.request<{ id: number; status: number }>({ method: 'PATCH', path: `/appointments/${id}/status`, body: { branch_id, status } }).then((r) => r.data);
  }
}
