import { writeFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

interface RecordedStep {
  method: string;
  url: string;
  body?: unknown;
}

/** Groups incoming requests by their x-session header and saves them when the app closes. */
export function recordRequests(app: FastifyInstance, file: string): void {
  const sessions = new Map<string, RecordedStep[]>();
  app.addHook('preHandler', async (request) => {
    const name = String(request.headers['x-session'] ?? 'default');
    const step: RecordedStep = { method: request.method, url: request.url };
    if (request.body !== undefined && request.body !== null) step.body = request.body;
    sessions.set(name, [...(sessions.get(name) ?? []), step]);
  });
  app.addHook('onClose', async () => {
    const scenarios = [...sessions].map(([name, steps]) => ({ name, steps }));
    writeFileSync(file, JSON.stringify({ version: 1, scenarios }, null, 2) + '\n');
  });
}
