import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // The deploy base path is decided later; override with BASE_PATH when needed.
  base: process.env.BASE_PATH ?? '/',
  plugins: [vue()],
  define: {
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
  },
  build: { sourcemap: false },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
  },
})
