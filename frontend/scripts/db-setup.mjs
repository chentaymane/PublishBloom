// Applies lib/schema.sql to DATABASE_URL. Idempotent.
//   npm run db:setup

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { connectionConfig, describeDbError, urlAdvice, urlProblem } from '../lib/dbconfig.js';

const here = dirname(fileURLToPath(import.meta.url));

// Load .env.local without adding a dependency.
try {
  const env = readFileSync(join(here, '..', '.env.local'), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env.local — rely on real env */ }

const url = process.env.DATABASE_URL;
const problem = urlProblem(url);
if (problem) {
  console.error(`${problem.message} (frontend/.env.local)`);
  process.exit(1);
}
const advice = urlAdvice(url);
if (advice) console.warn('Note:', advice);

const sql = readFileSync(join(here, '..', 'lib', 'schema.sql'), 'utf8');

const client = new pg.Client({ ...connectionConfig(url), connectionTimeoutMillis: 15000 });

try {
  await client.connect();
  await client.query(sql);
  const { rows } = await client.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' ORDER BY table_name`
  );
  console.log('Schema applied. Tables:', rows.map((r) => r.table_name).join(', '));
} catch (e) {
  console.error('Schema setup failed:', e.message);
  console.error(describeDbError(e).message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
