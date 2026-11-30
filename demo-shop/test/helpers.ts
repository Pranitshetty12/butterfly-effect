import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../src/server/app.ts';

const seed = readFileSync(new URL('../prisma/seed.sql', import.meta.url), 'utf8');

/** Restores the seed data and starts an app against it. Needs DATABASE_URL. */
export async function freshApp(): Promise<FastifyInstance> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required for API tests');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE E'\\\\_%'",
  );
  await client.query(`TRUNCATE ${rows.map((row) => `"${row.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await client.query(seed);
  await client.end();
  return buildApp(url);
}

export async function call(app: FastifyInstance, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, body?: object) {
  const response = await app.inject({ method, url, ...(body ? { payload: body } : {}) });
  return { status: response.statusCode, body: response.json() };
}
