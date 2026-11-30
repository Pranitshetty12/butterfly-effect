import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expandReport } from '@butterfly/runner';
import type { CompactReport } from '@butterfly/runner';
import { buildApi } from './app.ts';
import type { DemoChange } from './app.ts';
import { Runs } from './runs.ts';
import { Store } from './store.ts';

const root = resolve(import.meta.dirname, '../../..');
const data = process.env.BUTTERFLY_DATA ?? join(root, '.butterfly');
mkdirSync(data, { recursive: true });
const store = new Store(join(data, 'butterfly.sqlite'));
const changes = (JSON.parse(readFileSync(join(root, 'fixtures/demo-changes.json'), 'utf8')) as DemoChange[]).map(({ id, title, story }) => ({ id, title, story }));

const recorded = join(root, 'fixtures/recorded');
if (existsSync(recorded)) {
  const files = new Set(readdirSync(recorded));
  for (const change of changes) {
    if (!files.has(`${change.id}.json`)) continue;
    const report = expandReport(JSON.parse(readFileSync(join(recorded, `${change.id}.json`), 'utf8')) as CompactReport);
    const existing = store.get(change.id);
    if (existing?.report.createdAt !== report.createdAt || existing.summary.headline === undefined || process.env.REFRESH !== undefined) store.save(change.id, report, { title: change.title, story: change.story, origin: 'recorded' });
  }
}

const runs = new Runs((id, report) => {
  const change = changes.find((item) => item.id === id)!;
  const saved = `${id}-${Date.now().toString(36)}`;
  store.save(saved, report, { title: change.title, story: change.story, origin: 'live' });
  return saved;
});
const web = join(root, 'packages/web/dist');
const app = await buildApi({
  store,
  runs,
  demoRepo: join(root, '.butterfly/demo-repo'),
  changes,
  evaluationFile: join(root, 'fixtures/evaluation.json'),
  landingFile: join(root, 'fixtures/landing.json'),
  webRoot: existsSync(web) ? web : null,
});
const port = Number(process.env.PORT ?? 4400);
await app.listen({ port, host: '127.0.0.1' });
console.log(`Butterfly Effect is running at http://localhost:${port}`);
