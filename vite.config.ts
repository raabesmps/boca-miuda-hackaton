import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // The deploy base path is decided later; override with BASE_PATH when needed.
  base: process.env.BASE_PATH ?? '/',
  plugins: [vue()],
  build: { sourcemap: false },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
  },
})
