import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import eggplant from './framework/plugin'

export default defineConfig({
  plugins: [
    tailwindcss(),
    eggplant({
      routes: './routes.ts',
      schema: './schema.prisma',
      routesDir: './routes',
      db: './lib/db.ts',
    }),
  ],
})
