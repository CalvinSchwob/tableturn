// Verschlüsselung der gespeicherten Datenbank-Verbindungen. Aufruf: npm test
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { decrypt, encrypt, keyFrom } from './tenant-db.js';

const key = keyFrom('nur-fuer-den-test');
const url = 'mysql://restaurant@db.example.com:3306/tableturn';

test('Verbindung: verschlüsselt und wieder lesbar, jedes Mal anders', () => {
  const stored = encrypt(url, key);
  assert.equal(decrypt(stored, key), url);
  assert.ok(!stored.includes('restaurant'));
  assert.notEqual(stored, encrypt(url, key));
});

test('Verbindung: falscher Schlüssel, veränderte Daten und gekürzter Prüfwert werden abgelehnt', () => {
  const [v, iv, tag, data] = encrypt(url, key).split(':');
  const other = Buffer.from(data, 'base64');
  other[0] ^= 1;
  assert.throws(() => decrypt([v, iv, tag, data].join(':'), keyFrom('anderer')));
  assert.throws(() => decrypt([v, iv, tag, other.toString('base64')].join(':'), key));
  assert.throws(() => decrypt([v, iv, Buffer.from(tag, 'base64').subarray(0, 4).toString('base64'), data].join(':'), key));
});
