// @ts-check
// Vertragstest gegen MySQL (npm run test:int): startet eine Wegwerf-Datenbank, braucht Docker.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['db/store.test.mjs'],
    globalSetup: ['test/mysql-container.mjs'],
    setupFiles: ['test/mysql-url.mjs'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
