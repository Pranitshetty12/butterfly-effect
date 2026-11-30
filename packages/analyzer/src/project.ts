import { listTree, readBlobs } from './git.ts';
import type { TreeEntry } from './git.ts';
import type { ProjectConfig, SkippedFile } from './types.ts';

const MAX_BYTES = 1_000_000;
const CODE = /\.(ts|tsx|mts|cts)$/;
/** Files that can hold behavior but that this tool does not understand. */
const UNSUPPORTED = /\.(js|jsx|mjs|cjs|vue|svelte|astro|py|rb|go|rs|java|kt|cs|php|graphql|gql|wasm|node|sh)$/;
const TEXT = /\.(json|prisma|sql|yml|yaml|toml)$/;

export interface Project {
  commit: string;
  files: Map<string, string>;
  blobs: Map<string, string>;
  skipped: SkippedFile[];
  config: ProjectConfig;
}

export const DEFAULT_CONFIG: ProjectConfig = {
  name: 'project',
  sources: ['src'],
  tests: ['test', 'tests'],
  app: null,
  prisma: null,
  recordings: [],
  features: [],
};

/** Returns why a path is unsafe to use, or null. */
export function pathProblem(path: string): string | null {
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return 'absolute path';
  if (path.includes('\\')) return 'backslash in path';
  if (/[\u0000-\u001f\u007f‪-‮⁦-⁩]/.test(path)) return 'control characters in path';
  if (path.split('/').some((part) => part === '..' || part === '.' || part === '')) return 'path traversal';
  if (path.split('/').some((part) => /^(__proto__|constructor|prototype)$/.test(part))) return 'reserved object key in path';
  if (path.length > 400) return 'path too long';
  return null;
}

function classify(entry: TreeEntry): SkippedFile | 'read' | 'ignore' {
  const problem = pathProblem(entry.path);
  if (problem) return { path: entry.path, kind: 'hostile-path', detail: problem };
  if (entry.mode === '120000') return { path: entry.path, kind: 'unsupported-file', detail: 'symbolic link' };
  if (entry.mode === '160000') return { path: entry.path, kind: 'unsupported-file', detail: 'git submodule' };
  if (UNSUPPORTED.test(entry.path)) {
    return { path: entry.path, kind: 'unsupported-file', detail: 'language is not supported' };
  }
  if (!CODE.test(entry.path) && !TEXT.test(entry.path)) return 'ignore';
  if (entry.size > MAX_BYTES) return { path: entry.path, kind: 'too-large', detail: `${entry.size} bytes` };
  return 'read';
}

function strings(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? (value as string[]) : fallback;
}

export function parseConfig(text: string | undefined): ProjectConfig {
  if (text === undefined) return { ...DEFAULT_CONFIG };
  const raw = JSON.parse(text) as Record<string, any>;
  const inside = (value: unknown): value is string => typeof value === 'string' && pathProblem(value) === null;
  const app = raw.app;
  const prisma = raw.prisma;
  return {
    name: typeof raw.name === 'string' ? raw.name : DEFAULT_CONFIG.name,
    sources: strings(raw.sources, DEFAULT_CONFIG.sources).filter(inside),
    tests: strings(raw.tests, DEFAULT_CONFIG.tests).filter(inside),
    app:
      app && inside(app.module) && /^[A-Za-z_$][\w$]*$/.test(String(app.export))
        ? { module: app.module, export: String(app.export), isolation: app.isolation === 'app' ? 'app' : 'process' }
        : null,
    prisma:
      prisma && inside(prisma.schema) && inside(prisma.migrations)
        ? { schema: prisma.schema, migrations: prisma.migrations, seed: inside(prisma.seed) ? prisma.seed : null }
        : null,
    recordings: strings(raw.recordings, []).filter(inside),
    features: Array.isArray(raw.features)
      ? raw.features
          .filter((item: any) => typeof item?.name === 'string')
          .map((item: any) => ({ name: item.name as string, components: strings(item.components, []) }))
      : [],
  };
}

export async function loadProject(repo: string, commit: string, prefix = '', config?: ProjectConfig): Promise<Project> {
  const skipped: SkippedFile[] = [];
  const wanted: TreeEntry[] = [];
  for (const entry of await listTree(repo, commit, prefix)) {
    if (entry.path.split('/').includes('node_modules')) continue;
    const verdict = classify(entry);
    if (verdict === 'read') wanted.push(entry);
    else if (verdict !== 'ignore') skipped.push(verdict);
  }
  const contents = await readBlobs(repo, wanted.map((entry) => entry.blob));
  const files = new Map<string, string>();
  const blobs = new Map<string, string>();
  for (const entry of wanted) {
    files.set(entry.path, contents.get(entry.blob)!.toString('utf8'));
    blobs.set(entry.path, entry.blob);
  }
  return { commit, files, blobs, skipped, config: config ?? parseConfig(files.get('butterfly.config.json')) };
}

export function isCode(path: string): boolean {
  return CODE.test(path) && !path.endsWith('.d.ts');
}

function under(path: string, roots: readonly string[]): boolean {
  return roots.some((root) => root === '.' || path === root || path.startsWith(`${root.replace(/\/$/, '')}/`));
}

export function isTestFile(project: Project, path: string): boolean {
  return isCode(path) && (under(path, project.config.tests) || /\.(test|spec)\.tsx?$/.test(path));
}

export function isSourceFile(project: Project, path: string): boolean {
  return isCode(path) && (under(path, project.config.sources) || isTestFile(project, path));
}
