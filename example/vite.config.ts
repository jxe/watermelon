import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import * as path from 'path'

export default defineConfig({
  plugins: [tailwindcss(), react()],
  root: path.resolve(__dirname, '..'),
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    rollupOptions: {
      input: path.resolve(__dirname, 'client.ts'),
      output: {
        entryFileNames: 'client.js',
        assetFileNames: '[name][extname]',
      },
    },
  },
  resolve: {
    alias: {
      // Ensure relative imports within example/ resolve correctly
      '../src': path.resolve(__dirname, '../src'),
    },
  },
})
