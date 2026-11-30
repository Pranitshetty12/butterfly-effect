import { buildApp } from './app.ts';
import { recordRequests } from './recorder.ts';

const app = await buildApp();
if (process.env.RECORD_TO) recordRequests(app, process.env.RECORD_TO);
await app.listen({ port: Number(process.env.PORT ?? 4100), host: '127.0.0.1' });
const stop = () => void app.close().then(() => process.exit(0));
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
// Lets a recording script stop the server cleanly on every platform.
if (process.env.RECORD_STDIN) process.stdin.resume().once('end', stop);
