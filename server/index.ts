/// <reference types="node" />
// HTTP-шлюз (BFF) для продакшена: node server/index.ts
// MYDOC_TOKEN задан → работает с настоящим https://api.my-doc.kz/api, иначе — с демо-данными.
// Приложение подключается к нему через EXPO_PUBLIC_GATEWAY_URL.
import { MyDocClient, fetchTransport } from '../src/core/mydoc/client.ts';
import { createFixtures } from '../src/core/mydoc/fixtures.ts';
import { createMockServer } from '../src/core/mydoc/mock-server.ts';
import { Gateway } from '../src/core/gateway/gateway.ts';
import { DemoAuthProvider } from '../src/core/gateway/auth.ts';
import { almatyToday } from '../src/core/time.ts';
import { createGatewayServer } from './app.ts';

const PORT = Number(process.env.PORT ?? 8787);
const token = process.env.MYDOC_TOKEN;
const transport = token
  ? fetchTransport(process.env.MYDOC_URL ?? 'https://api.my-doc.kz/api', token)
  : createMockServer(createFixtures(almatyToday())).transport;
const api = new MyDocClient(transport, { minIntervalMs: token ? 2000 : 0 });
const gw = new Gateway(api, new DemoAuthProvider());

// Прогрев справочников до первых пользователей и фоновое обновление до истечения кэша (10 мин).
const warm = () => gw.warmup().then((r) => console.log(`справочники обновлены: ${r.branches} филиал(ов), ${r.requests} запрос(ов)`)).catch((e) => console.error('прогрев не удался:', e.message));
warm();
(setInterval(warm, 9 * 60_000) as unknown as { unref(): void }).unref();

createGatewayServer(gw, { mode: token ? 'mydoc' : 'demo', allowOrigin: process.env.ALLOW_ORIGIN })
  .listen(PORT, () => console.log(`MyDoc gateway on :${PORT} (${token ? 'MyDoc API' : 'demo data'})`));
