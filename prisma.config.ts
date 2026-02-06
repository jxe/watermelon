import 'dotenv/config'
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'example/schema.prisma',
  migrations: {
    path: 'example/migrations',
    seed: 'npx tsx example/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL!,
  },
})
