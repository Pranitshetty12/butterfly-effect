import { buildApp } from './app.ts';
import { recordRequests } from './recorder.ts';

const app = await buildApp();
if (process.env.RECORD_TO) recordRequests(app, process.env.RECORD_TO);
await app.listen({ port: Number(process.env.PORT ?? 4100), host: '127.0.0.1' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}
