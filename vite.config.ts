import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import watermelon from './framework/plugin'

export default defineConfig({
  plugins: [
    tailwindcss(),
    watermelon({
      routes: './routes.ts',
      schema: './schema.prisma',
      routesDir: './routes',
      db: './lib/db.ts',
    }),
  ],
})
