// @ts-check
// Sicherheitsprüfung des Repos, braucht Docker:
//   npm run security           alles: Geheimnisse (Historie und Stand), Workflows, Pakete, Code
//   npm run security:staged    nur Geheimnisse in den vorgemerkten Änderungen (Git-Hook vor dem Commit)
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '../..');
const COMPOSE = ['compose', '-f', path.join(import.meta.dirname, 'compose.yaml')];
const LEAKS = ['--no-banner', '--redact', '--verbose'];
const staged = process.argv.includes('--staged');

const src = mkdtempSync(path.join(tmpdir(), 'tableturn-scan-'));
chmodSync(src, 0o755); // die Scanner laufen als andere Benutzer
const env = { ...process.env, SCAN_SRC: src };

/** @param {string[]} args */
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
/** @param {string} command @param {string[]} args */
const run = (command, args) => spawnSync(command, args, { cwd: ROOT, env, stdio: 'inherit' }).status === 0;
/** @param {string} service @param {string[]} args */
const scan = (service, ...args) => run('docker', [...COMPOSE, 'run', '--rm', '--no-deps', '-T', service, ...args]);

/** Vorgemerkte Fassung der Dateien in den Scan-Ordner legen. @param {string[]} files */
function exportIndex(files) {
  execFileSync('git', ['checkout-index', '-z', '--stdin', `--prefix=${src}/`], { cwd: ROOT, input: files.join('\0') });
}

/** Herkunft der installierten Pakete prüfen. npm ohne Shell starten, damit es auch unter Windows läuft. */
function npmSignatures() {
  const npm = process.env['npm_execpath'];
  if (!npm) throw new Error('Bitte über `npm run security` starten.');
  return run(process.execPath, [npm, 'audit', 'signatures']);
}

/** @returns {Record<string, () => boolean>} */
function allChecks() {
  execFileSync('git', ['clone', '--quiet', '--no-local', ROOT, src]); // Historie
  // Arbeitsstand darüberlegen: versionierte und neue Dateien, nie ignorierte wie .env
  for (const file of git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate').split('\0').filter(Boolean)) {
    const from = path.join(ROOT, file);
    if (existsSync(from)) cpSync(from, path.join(src, file));
    else rmSync(path.join(src, file), { force: true });
  }
  const config = existsSync(path.join(src, '.betterleaks.toml')) ? ['--config', '/src/.betterleaks.toml'] : [];
  return {
    'Geheimnisse in der Historie': () => scan('betterleaks', 'git', ...LEAKS, ...config, '/src'),
    'Geheimnisse im Stand': () => scan('betterleaks', 'dir', ...LEAKS, ...config, '/src'),
    'Workflows: Sicherheit': () => scan('zizmor', '--offline', '/src'),
    'Workflows: Syntax': () => scan('actionlint', '-color=false'),
    'Pakete: Signaturen': npmSignatures,
    'Pakete: bekannte Lücken': () => scan('osv-scanner', 'scan', 'source', '--recursive', '/src'),
    'Pakete und Konfiguration': () => scan('trivy', 'fs', '--quiet', '--scanners', 'vuln,misconfig', '--severity', 'CRITICAL,HIGH', '--ignore-unfixed', '--exit-code', '1', '/src'),
    'Eigener Code': () => scan('semgrep', 'semgrep', 'scan', '--error', '--metrics=off', '--quiet', '--config', 'p/default', '/src'),
  };
}

/** @returns {Record<string, () => boolean>} */
function stagedChecks() {
  const files = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
  if (files.length === 0) return {};
  exportIndex([...new Set([...files, ...git('ls-files', '-z', '--', '.betterleaks.toml').split('\0').filter(Boolean)])]);
  const config = existsSync(path.join(src, '.betterleaks.toml')) ? ['--config', '/src/.betterleaks.toml'] : [];
  return { 'Geheimnisse in den vorgemerkten Änderungen': () => scan('betterleaks', 'dir', ...LEAKS, ...config, '/src') };
}

/** @type {string[]} */
const failed = [];
try {
  for (const [name, check] of Object.entries(staged ? stagedChecks() : allChecks())) {
    console.log(`\n== ${name}`);
    if (!check()) failed.push(name);
  }
} finally {
  rmSync(src, { recursive: true, force: true });
}

if (failed.length > 0) {
  console.error(`\nBefunde in: ${failed.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('\nKeine Befunde.');
}
