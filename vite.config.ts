import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { campaignPackage } from './scripts/campaign-plugin'

export default defineConfig(({ command, mode }) => ({
  // The deploy base path is decided later; override with BASE_PATH when needed.
  base: process.env.BASE_PATH ?? '/',
  plugins: [vue(), campaignPackage()],
  define: {
    // D191: the inspector exists only while developing or in the dedicated technical build.
    __INSPECTOR__: JSON.stringify(command === 'serve' || mode === 'inspector'),
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
  },
  build: { sourcemap: false },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
  },
}))
