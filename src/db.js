import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

// one shared client, so we don't open a new connection pool in every file
export const prisma = new PrismaClient({ adapter });
