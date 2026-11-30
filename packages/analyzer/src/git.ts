import { spawn } from 'node:child_process';

/**
 * Git runs against repositories we do not trust, so every call disables the
 * settings a repository can use to make git execute something.
 */
const SAFE = [
  '-c', 'core.fsmonitor=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.pager=cat',
  '-c', 'protocol.allow=never',
  '-c', 'core.quotePath=false',
];

export function safeGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };
}

export function git(repo: string, args: string[], input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...SAFE, '-C', repo, ...args], { env: safeGitEnv(), windowsHide: true });
    const out: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`git ${args[0]} failed: ${err.trim().slice(0, 400)}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

/** Resolves user input to a full commit hash. Option-like and malformed input is refused. */
export async function resolveCommit(repo: string, rev: string): Promise<string> {
  if (rev.length === 0 || rev.length > 200 || rev.startsWith('-') || /[\s\0]/.test(rev)) {
    throw new Error('Not a valid revision name');
  }
  const out = await git(repo, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`]).catch(() => null);
  const hash = out?.toString('utf8').trim() ?? '';
  if (!/^[0-9a-f]{40,64}$/.test(hash)) throw new Error(`Unknown revision ${JSON.stringify(rev)}`);
  return hash;
}

export interface TreeEntry {
  path: string;
  mode: string;
  blob: string;
  size: number;
}

export async function listTree(repo: string, commit: string, prefix = ''): Promise<TreeEntry[]> {
  const spec = prefix ? `${commit}:${prefix}` : commit;
  const out = (await git(repo, ['ls-tree', '-r', '-z', '-l', '--full-tree', spec])).toString('utf8');
  const entries: TreeEntry[] = [];
  for (const line of out.split('\0')) {
    const match = /^(\d{6}) (\w+) ([0-9a-f]+) +(\S+)\t([\s\S]+)$/.exec(line);
    if (match) entries.push({ mode: match[1]!, blob: match[3]!, size: Number(match[4]) || 0, path: match[5]! });
  }
  return entries;
}

export async function readBlobs(repo: string, blobs: readonly string[]): Promise<Map<string, Buffer>> {
  const unique = [...new Set(blobs)];
  const result = new Map<string, Buffer>();
  if (unique.length === 0) return result;
  const out = await git(repo, ['cat-file', '--batch'], unique.join('\n') + '\n');
  let at = 0;
  for (const blob of unique) {
    const end = out.indexOf(10, at);
    const header = out.subarray(at, end).toString('utf8').split(' ');
    const size = Number(header[2]);
    if (header[0] !== blob || !Number.isFinite(size)) throw new Error(`Could not read git object ${blob}`);
    result.set(blob, out.subarray(end + 1, end + 1 + size));
    at = end + 1 + size + 1;
  }
  return result;
}
