// @ts-check
// Schnelle Tests ohne Datenbank (npm test). MySQL prüft vitest.int.config.mjs.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['db/**/*.test.mjs', 'test/**/*.test.mjs'],
    // Leer, damit ein gesetztes MYSQL_URL die Tests nie auf eine echte Datenbank richtet.
    env: { MYSQL_URL: '' },
    // jsQR ist ein klassisches Browser-Skript und muss unverändert laden.
    server: { deps: { external: [/public\/js\/vendor\//] } },
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['server.js', 'wallet.js', 'db/*.js', 'public/js/*.js'],
      reporter: ['text-summary', 'html'],
      // Die Abdeckung darf nicht sinken. Steigt sie, hebt ein lokaler Lauf die Werte an (auf ganze Prozent abgerundet).
      thresholds: { lines: 10, functions: 10, branches: 6, statements: 9, autoUpdate: (neu) => Math.floor(neu) },
    },
  },
});
