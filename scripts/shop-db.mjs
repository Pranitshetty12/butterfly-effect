// Starts (or reuses) the Postgres used by the demo shop's own tests and prints its URL.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

const NAME = 'butterfly-shop-db';
const PORT = process.env.SHOP_DB_PORT ?? '55433';
const URL = `postgresql://shop:shop@127.0.0.1:${PORT}/shop`;
const docker = (args, options = {}) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...options });

if (process.argv[2] === 'down') {
  spawnSync('docker', ['rm', '-f', NAME]);
  process.exit(0);
}
if (!docker(['ps', '-q', '-f', `name=^${NAME}$`]).trim()) {
  spawnSync('docker', ['rm', '-f', NAME]);
  docker(['run', '-d', '--name', NAME, '--memory', '256m', '-p', `127.0.0.1:${PORT}:5432`,
    '-e', 'POSTGRES_USER=shop', '-e', 'POSTGRES_PASSWORD=shop', '-e', 'POSTGRES_DB=shop',
    'postgres:17-alpine', '-c', 'fsync=off']);
}
const psql = (sql) => docker(['exec', '-i', NAME, 'psql', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'shop', 'shop'], { input: sql });
for (let attempt = 0; ; attempt++) {
  try {
    psql('select 1');
    break;
  } catch (error) {
    if (attempt > 60) throw error;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
const migrations = readdirSync('demo-shop/prisma/migrations').filter((name) => !name.includes('.')).sort();
psql('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
for (const name of migrations) psql(readFileSync(`demo-shop/prisma/migrations/${name}/migration.sql`, 'utf8'));
psql(readFileSync('demo-shop/prisma/seed.sql', 'utf8'));
console.log(URL);
