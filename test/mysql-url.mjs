// @ts-check
// Reicht die Adresse der Wegwerf-Datenbank an die Tests weiter. Ohne sie bricht der Lauf ab, statt MySQL zu überspringen.
import { inject } from 'vitest';

const url = inject('mysqlUrl');
if (!url) throw new Error('Keine Adresse der Test-Datenbank erhalten.');
process.env['MYSQL_URL'] = url;
