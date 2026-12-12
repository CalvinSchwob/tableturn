// @ts-check
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import { readFileSync, globSync } from 'node:fs';
import tseslint from 'typescript-eslint';

// Dateien mit `// @ts-check` bekommen zusätzlich die typgestützten Regeln.
const typed = globSync(['*.mjs', '*.js', 'db/*.{js,mjs}', 'test/*.mjs', 'scripts/**/*.mjs', 'public/js/*.js']).filter((f) => readFileSync(f, 'utf8').startsWith('// @ts-check'));

export default defineConfig(
  globalIgnores(['public/js/vendor/**', 'coverage/**', 'data/**']),
  js.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }], // `== null` prüft bewusst auf null und undefined
      'no-alert': 'error', // Altbestand: eslint-suppressions.json
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  { files: ['server.js', 'wallet.js', 'db/**/*.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['*.mjs', 'db/**/*.mjs', 'test/**/*.mjs', 'scripts/**/*.mjs'], languageOptions: { globals: globals.node } },
  { files: ['public/js/**'], languageOptions: { globals: globals.browser } },
  // Die Prüfung der Zugangsdaten sucht absichtlich nach Steuerzeichen.
  { files: ['db/tenant-db.js'], rules: { 'no-control-regex': 'off' } },
  // core.js läuft im Server und im Browser: nur, was beide kennen (docs/architektur.md).
  { files: ['public/js/core.js', 'public/js/store-memory.js'], languageOptions: { globals: { ...Object.fromEntries(Object.keys(globals.browser).map((n) => [n, 'off'])), ...globals['shared-node-browser'] } } },
  { files: typed, extends: [tseslint.configs.strictTypeChecked], languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } } },
);
