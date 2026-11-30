// Builds .butterfly/demo-repo: a real git repository holding the demo shop, one branch per scripted change.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function applyEdits(read, edits) {
  const out = new Map();
  for (const edit of edits) {
    const text = out.get(edit.file) ?? read(edit.file);
    const count = text.split(edit.find).length - 1;
    if (count !== 1) throw new Error(`${edit.file}: expected exactly one match, found ${count}: ${edit.find}`);
    out.set(edit.file, text.replace(edit.find, () => edit.replace));
  }
  return out;
}

export function buildDemoRepo(target, changeSets) {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Tidewater', GIT_AUTHOR_EMAIL: 'dev@example.test', GIT_AUTHOR_DATE: '2026-01-05T09:00:00Z',
    GIT_COMMITTER_NAME: 'Tidewater', GIT_COMMITTER_EMAIL: 'dev@example.test', GIT_COMMITTER_DATE: '2026-01-05T09:00:00Z',
  };
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', ...args], { cwd: target, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  rmSync(target, { recursive: true, force: true, maxRetries: 5 });
  mkdirSync(target, { recursive: true });
  const files = execFileSync('git', ['ls-files', '-z', 'demo-shop'], { encoding: 'utf8' }).split(String.fromCharCode(0)).filter(Boolean);
  for (const file of files) {
    if (!existsSync(file)) continue;
    const to = join(target, file.slice('demo-shop/'.length));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(file, to);
  }
  writeFileSync(join(target, '.gitignore'), 'node_modules/\ndist/\nsrc/generated/\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'Tidewater Shop baseline');
  for (const change of changeSets) {
    git('checkout', '-q', '-b', change.id, 'main');
    for (const [file, text] of applyEdits((name) => readFileSync(join(target, name), 'utf8'), change.edits)) {
      writeFileSync(join(target, file), text);
    }
    git('commit', '-q', '-am', change.title);
  }
  git('checkout', '-q', 'main');
  return git('rev-parse', 'main').trim();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const changes = JSON.parse(readFileSync('fixtures/demo-changes.json', 'utf8'));
  const target = process.argv[2] ?? '.butterfly/demo-repo';
  const head = buildDemoRepo(target, changes);
  console.log(`${target} at ${head.slice(0, 10)} with ${changes.length} change branches`);
}
