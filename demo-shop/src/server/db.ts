import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';

export type Db = PrismaClient;

export function connect(url: string): Db {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 2 }) });
}
