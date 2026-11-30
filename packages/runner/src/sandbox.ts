import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { docker, dockerOk, dockerStream } from './docker.ts';
import { tar } from './tar.ts';
import type { TarEntry } from './tar.ts';

export type Side = 'old' | 'new';
const POSTGRES = 'postgres:17-alpine';
const IDENTIFIER = /^[A-Za-z_][\w$ -]{0,62}$/;

export interface Limits {
  memory: string;
  cpus: string;
  pids: number;
  seconds: number;
}

export const LIMITS: Limits = { memory: '512m', cpus: '1.5', pids: 128, seconds: 1500 };

/** The flags every container that runs project code gets. */
export function isolationFlags(run: string, network: string, limits: Limits = LIMITS): string[] {
  return [
    '--label', `butterfly.run=${run}`,
    '--network', network,
    '--user', '1000:1000',
    '--read-only',
    '--tmpfs', '/work:rw,exec,nosuid,nodev,size=256m,uid=1000,gid=1000',
    '--tmpfs', '/tmp:rw,nosuid,nodev,size=96m,uid=1000,gid=1000',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--memory', limits.memory,
    '--memory-swap', limits.memory,
    '--cpus', limits.cpus,
    '--pids-limit', String(limits.pids),
    '--ulimit', 'nofile=1024:1024',
    '--ulimit', 'core=0',
    '--ipc', 'private',
    '--init',
    '--env', 'HOME=/tmp',
    '--env', 'TZ=UTC',
  ];
}

export interface Job {
  op: 'calls' | 'scenarios';
  module?: string;
  export?: string;
  items: unknown[];
  timeoutMs: number;
  /** Start a new process for this job and throw it away afterwards. */
  fresh?: boolean;
  /** Start a new process for every item. */
  perItem?: boolean;
}

/** A connection to the supervisor inside one container. */
export class Channel {
  readonly #child;
  readonly #waiting = new Map<number, { resolve: (items: any[]) => void; reject: (error: Error) => void }>();
  #id = 0;
  #closed: Error | null = null;
  readonly ready: Promise<void>;

  constructor(container: string) {
    const nonce = randomBytes(18).toString('base64url');
    this.#child = dockerStream(['exec', '-i', container, 'node', '/bf/supervisor.mjs']);
    this.#child.stdin.on('error', () => {});
    this.#child.stdin.write(JSON.stringify({ nonce }) + '\n');
    let stderr = '';
    this.#child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-2000)));
    this.ready = new Promise((resolve, reject) => {
      const lines = createInterface({ input: this.#child.stdout, crlfDelay: Infinity });
      lines.on('line', (line) => {
        // Project code can print, but it does not know the nonce.
        if (!line.startsWith(`${nonce} `)) return;
        const message = JSON.parse(line.slice(nonce.length + 1)) as { ready?: boolean; id?: number; items?: any[]; error?: string };
        if (message.ready) return resolve();
        const waiter = this.#waiting.get(message.id!);
        this.#waiting.delete(message.id!);
        if (message.error) waiter?.reject(new Error(message.error));
        else waiter?.resolve(message.items!);
      });
      this.#child.on('close', () => {
        this.#closed = new Error(`The sandbox process ended. ${stderr.trim()}`);
        reject(this.#closed);
        for (const waiter of this.#waiting.values()) waiter.reject(this.#closed);
        this.#waiting.clear();
      });
    });
    this.ready.catch(() => {});
  }

  async send(job: Job): Promise<any[]> {
    await this.ready;
    if (this.#closed) throw this.#closed;
    if (job.items.length === 0) return [];
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#child.stdin.write(JSON.stringify({ id, ...job }) + '\n');
    });
  }

  close(): void {
    this.#child.stdin.end();
    this.#child.kill();
  }
}

export class Sandbox {
  readonly run: string;
  readonly #secrets = { admin: secret(), old: secret(), new: secret() };
  readonly #channels: Channel[] = [];
  #database = false;
  #tables: string[] = [];

  constructor() {
    this.run = randomBytes(5).toString('hex');
    live.add(this.run);
  }

  name(part: string): string {
    return `bf-${this.run}-${part}`;
  }

  async start(sides: Record<Side, { image: string; files: readonly TarEntry[] }>): Promise<void> {
    for (const side of ['old', 'new'] as const) {
      await dockerOk(['network', 'create', '--internal', '--label', `butterfly.run=${this.run}`, this.name(side)]);
      await dockerOk(['run', '-d', '--name', this.name(`${side}-app`), ...isolationFlags(this.run, this.name(side)), sides[side].image, 'sleep', String(LIMITS.seconds)]);
      await dockerOk(['exec', '-i', this.name(`${side}-app`), 'tar', '-xf', '-', '-C', '/work', '--no-same-owner', '--no-same-permissions'], { input: tar(sides[side].files) });
      await dockerOk([
        'exec', this.name(`${side}-app`), 'sh', '-c',
        // A real folder of links: tools may write their caches beside the read-only packages.
        'mkdir /work/node_modules && ln -s /deps/node_modules/* /work/node_modules/ 2>/dev/null; ln -s /deps/node_modules/.bin /work/node_modules/.bin',
      ]);
    }
  }

  /** Runs one command inside a side's container. */
  exec(side: Side, command: readonly string[], options: { env?: Record<string, string>; timeoutMs?: number; input?: string } = {}) {
    const env = Object.entries(options.env ?? {}).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
    return docker(['exec', '-i', ...env, this.name(`${side}-app`), ...command], {
      timeoutMs: options.timeoutMs ?? 120_000,
      ...(options.input === undefined ? {} : { input: options.input }),
    });
  }

  channel(side: Side): Channel {
    const channel = new Channel(this.name(`${side}-app`));
    this.#channels.push(channel);
    return channel;
  }

  /** Starts Postgres and builds one template per side. Both start from the same data. */
  async startDatabase(templates: Record<Side, { migrations: string[]; seed: string | null; after: string[] }>): Promise<void> {
    await dockerOk([
      'run', '-d', '--name', this.name('db'), '--label', `butterfly.run=${this.run}`, '--network', this.name('old'), '--network-alias', 'db',
      '--memory', '384m', '--pids-limit', '256', '--security-opt', 'no-new-privileges',
      '--env', `POSTGRES_PASSWORD=${this.#secrets.admin}`, POSTGRES,
      '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off', '-c', 'shared_buffers=32MB', '-c', 'max_connections=120', '-c', 'autovacuum=off',
    ], { timeoutMs: 180_000 });
    await dockerOk(['network', 'connect', '--alias', 'db', this.name('new'), this.name('db')]);
    await this.#waitForDatabase();
    this.#database = true;
    for (const side of ['old', 'new'] as const) {
      await this.#admin(`CREATE ROLE app_${side} LOGIN PASSWORD '${this.#secrets[side]}' NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 40;
CREATE DATABASE tpl_${side} OWNER app_${side};
REVOKE ALL ON DATABASE tpl_${side} FROM PUBLIC;`);
      const { migrations, seed, after } = templates[side];
      for (const sql of [...migrations, ...(seed === null ? [] : [seed]), ...after]) await this.#untrustedSql(side, `tpl_${side}`, sql);
    }
    const out = await this.#admin(`\\connect tpl_old\nSELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1;`);
    this.#tables = out.split('\n').map((line) => line.trim()).filter((line) => IDENTIFIER.test(line));
  }

  async #waitForDatabase(): Promise<void> {
    for (let attempt = 0; attempt < 120; attempt++) {
      // The image restarts once while initialising; TCP only answers after that.
      const probe = await docker(['exec', '-e', `PGPASSWORD=${this.#secrets.admin}`, this.name('db'), 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-c', 'select 1'], { timeoutMs: 10_000 });
      if (probe.code === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new Error('The sandbox database did not start');
  }

  async #psql(user: string, password: string, database: string, script: string, restricted: boolean): Promise<string> {
    // \restrict stops psql meta commands such as \! inside untrusted SQL.
    const token = randomBytes(12).toString('hex');
    const input = restricted ? `\\restrict ${token}\n${script}\n` : script;
    return dockerOk(
      ['exec', '-i', '--user', '65534', '-e', `PGPASSWORD=${password}`, '-e', 'PGOPTIONS=-c statement_timeout=60000', this.name('db'), 'psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', user, database],
      { input, timeoutMs: 180_000 },
    );
  }

  #admin(script: string): Promise<string> {
    return this.#psql('postgres', this.#secrets.admin, 'postgres', script, false);
  }

  async #untrustedSql(side: Side, database: string, sql: string): Promise<void> {
    await this.#psql(`app_${side}`, this.#secrets[side], database, sql, true);
  }

  url(side: Side, database: string): string {
    return `postgresql://app_${side}:${this.#secrets[side]}@db:5432/${database}`;
  }

  /** Fresh copies of a side's template. Every scenario gets its own. */
  async createDatabases(side: Side, names: readonly string[]): Promise<void> {
    await this.#admin(names.map((name) => `CREATE DATABASE ${name} TEMPLATE tpl_${side} OWNER app_${side};\nREVOKE ALL ON DATABASE ${name} FROM PUBLIC;`).join('\n'));
  }

  /** The full contents of each database, then the databases are dropped. */
  async dumpAndDrop(names: readonly string[]): Promise<Map<string, Record<string, Record<string, unknown>[]>>> {
    const fields = this.#tables.map(
      (table) => `'${table}', (SELECT coalesce(json_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text), '[]') FROM public."${table}" x)`,
    );
    const script = names.map((name) => `\\connect ${name}\nSELECT '${name} ' || json_build_object(${fields.join(', ')})::text;`).join('\n');
    const out = await this.#admin(script);
    const dumps = new Map<string, Record<string, Record<string, unknown>[]>>();
    for (const line of out.split('\n')) {
      const space = line.indexOf(' ');
      if (space > 0 && names.includes(line.slice(0, space))) dumps.set(line.slice(0, space), JSON.parse(line.slice(space + 1)));
    }
    await this.drop(names);
    return dumps;
  }

  async drop(names: readonly string[]): Promise<void> {
    await this.#admin(names.map((name) => `DROP DATABASE IF EXISTS ${name} WITH (FORCE);`).join('\n'));
  }

  get hasDatabase(): boolean {
    return this.#database;
  }

  async close(): Promise<void> {
    for (const channel of this.#channels) channel.close();
    await removeRun(this.run);
    live.delete(this.run);
  }
}

const live = new Set<string>();

/** Removes everything this process started. Used when it is interrupted. */
export async function removeOwnRuns(): Promise<void> {
  for (const run of live) await removeRun(run);
}

function secret(): string {
  return randomBytes(18).toString('hex');
}

/** Removes every container and network of one run. Safe to repeat. */
export async function removeRun(run: string): Promise<void> {
  const filter = ['--filter', `label=butterfly.run=${run}`];
  const containers = (await docker(['ps', '-aq', ...filter])).stdout.split('\n').filter(Boolean);
  if (containers.length > 0) await docker(['rm', '-f', '-v', ...containers]);
  const networks = (await docker(['network', 'ls', '-q', ...filter])).stdout.split('\n').filter(Boolean);
  for (const network of networks) await docker(['network', 'rm', network]);
}

/** Removes what crashed runs left behind. */
export async function removeStaleRuns(olderThanSeconds = LIMITS.seconds + 300): Promise<number> {
  const out = (await docker(['ps', '-a', '--filter', 'label=butterfly.run', '--format', '{{.Label "butterfly.run"}} {{.ID}}'])).stdout;
  const stale = new Set<string>();
  for (const line of out.split('\n').filter(Boolean)) {
    const [run, id] = line.split(' ');
    const created = (await docker(['inspect', '-f', '{{.Created}}', id!])).stdout.trim();
    if (Date.now() - Date.parse(created) > olderThanSeconds * 1000) stale.add(run!);
  }
  for (const run of stale) await removeRun(run);
  return stale.size;
}
