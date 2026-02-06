// Prisma 7 client singleton with PostgreSQL adapter.
// Exports both the Prisma client and the raw pg.Pool (needed for mutations + LISTEN).

import 'dotenv/config'
import pg from 'pg'
import { PrismaClient } from '../generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL!,
})

const adapter = new PrismaPg(pool)

export const prisma = new PrismaClient({ adapter })
