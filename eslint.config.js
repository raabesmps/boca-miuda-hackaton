import tseslint from 'typescript-eslint'
import vue from 'eslint-plugin-vue'

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'dist-inspector/**', 'dist-campaign/**', 'playwright-report/**', 'test-results/**', '.serena/**'] },
  ...tseslint.configs.recommended,
  ...vue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    // Formatting is not enforced; correctness rules stay on.
    rules: {
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/html-self-closing': 'off',
      'vue/html-indent': 'off',
      'vue/html-closing-bracket-newline': 'off',
    },
  },
  {
    // The interface reads the public projection only: never engine internals,
    // and the components never touch the engine at all (type imports excepted).
    files: ['src/app/**/*.{ts,vue}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../engine/*', '../../engine/*'], message: 'Import from the engine index only.' }] },
      ],
    },
  },
  {
    files: ['src/app/**/*.vue'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../engine', '../engine/*', '../persistence/*'], allowTypeImports: true, message: 'Components receive the public view from useGame.' }] },
      ],
    },
  },
  {
    // The rules engine stays pure: no UI, no clock, no randomness, no storage.
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['vue', 'vue-*', '@vue/*', '../app/*', '../persistence/*'] }],
      'no-restricted-globals': [
        'error',
        'window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'Date', 'performance',
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'The engine must be deterministic.' },
        { object: 'Date', property: 'now', message: 'The engine must not read the clock.' },
      ],
    },
  },
)
