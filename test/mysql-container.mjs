// @ts-check
// Startet MySQL für die Integrationstests (test/compose.yaml) und räumt den Container danach weg.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const COMPOSE = ['compose', '-f', path.join(import.meta.dirname, 'compose.yaml'), '-p', `tableturn-test-${String(process.pid)}`];
const password = randomBytes(16).toString('hex');
const env = { ...process.env, MYSQL_ROOT_PASSWORD: password };
const compose = (/** @type {string[]} */ ...args) => execFileSync('docker', [...COMPOSE, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

/** @param {import('vitest/node').TestProject} project */
export default function setup(project) {
  const stop = () => compose('down', '--volumes');
  try {
    compose('up', '--detach', '--wait', '--quiet-pull');
    const address = compose('port', 'mysql', '3306').trim();
    // MySQL 8.4 nimmt die Anmeldung nur verschlüsselt an; das Zertifikat des Containers ist selbst signiert.
    const ssl = encodeURIComponent(JSON.stringify({ rejectUnauthorized: false }));
    project.provide('mysqlUrl', `mysql://root:${password}@${address}/tableturn?ssl=${ssl}`);
  } catch (err) {
    stop();
    throw err;
  }
  return stop;
}
