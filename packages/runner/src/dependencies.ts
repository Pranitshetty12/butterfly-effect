import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { docker } from './docker.ts';
import { tar } from './tar.ts';

const BASE_IMAGE = 'node:24-slim';
const HARNESS = new URL('../harness/', import.meta.url);

export class DependencyError extends Error {}

/** Why a lockfile cannot be trusted to install from the public registry alone, or null. */
export function lockfileProblem(lock: string): string | null {
  let parsed: { lockfileVersion?: number; packages?: Record<string, { resolved?: string; integrity?: string; link?: boolean; inBundle?: boolean }> };
  try {
    parsed = JSON.parse(lock);
  } catch {
    return 'package-lock.json is not valid JSON';
  }
  if (!parsed.packages || (parsed.lockfileVersion ?? 0) < 2) return 'package-lock.json is older than version 2';
  for (const [name, item] of Object.entries(parsed.packages)) {
    if (name === '') continue;
    if (item.link) return `${name} links to a local folder`;
    if (item.inBundle) continue;
    if (!item.resolved?.startsWith('https://registry.npmjs.org/')) return `${name} does not come from the npm registry`;
    if (!item.integrity) return `${name} has no integrity hash`;
  }
  return null;
}

/** Keeps only what installing needs. Scripts and everything else are dropped. */
export function sanitizePackageJson(text: string): string {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ['name', 'version', 'type', 'dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'overrides', 'engines']) {
    if (raw[key] !== undefined) out[key] = raw[key];
  }
  return JSON.stringify(out);
}

const DOCKERFILE = `FROM ${BASE_IMAGE}
RUN rm -rf /opt/yarn* /usr/local/bin/yarn* && mkdir -p /work /deps /bf
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund --loglevel=error --registry=https://registry.npmjs.org/
COPY bf/ /bf/
USER 1000:1000
WORKDIR /work
`;

/** Builds (or reuses) an image holding the locked dependencies and the harness. Runs no project code. */
export async function prepareImage(files: ReadonlyMap<string, string>): Promise<string> {
  const manifest = files.get('package.json');
  const lock = files.get('package-lock.json');
  if (!manifest) throw new DependencyError('There is no package.json');
  if (!lock) throw new DependencyError('Only npm lockfiles (package-lock.json) are supported');
  const problem = lockfileProblem(lock);
  if (problem) throw new DependencyError(problem);
  const dir = fileURLToPath(HARNESS);
  const harness = readdirSync(dir).filter((name) => name.endsWith('.mjs')).sort();
  const context = [
    { path: 'Dockerfile', data: Buffer.from(DOCKERFILE) },
    { path: 'package.json', data: Buffer.from(sanitizePackageJson(manifest)) },
    { path: 'package-lock.json', data: Buffer.from(lock) },
    ...harness.map((name) => ({ path: `bf/${name}`, data: readFileSync(new URL(name, HARNESS)) })),
  ];
  const hash = createHash('sha256');
  for (const item of context) hash.update(item.path).update('\0').update(item.data).update('\0');
  const tag = `butterfly-deps:${hash.digest('hex').slice(0, 24)}`;
  if ((await docker(['image', 'inspect', tag])).code === 0) return tag;
  const build = await docker(['build', '-q', '-t', tag, '--label', 'butterfly=deps', '-'], { input: tar(context), timeoutMs: 600_000 });
  if (build.code !== 0) throw new DependencyError(`Dependencies could not be installed: ${build.stderr.trim().slice(-800)}`);
  return tag;
}
