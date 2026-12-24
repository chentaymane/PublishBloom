import { NextResponse } from 'next/server';
import { query } from '../../../lib/db';
import { describeDbError, urlProblem } from '../../../lib/dbconfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Is the app able to do its job? Public, so an uptime monitor (or a person who
// cannot sign in) can ask. It names the kind of problem, never the host, user
// or raw error.
//
// The answer is remembered briefly: a public endpoint must not be a way to
// keep the database busy.
const REMEMBER_MS = 20000;
let last = null;
let running = null;

async function check() {
  const problem = urlProblem(process.env.DATABASE_URL);
  if (problem) return { ok: false, ...problem };
  try {
    // The newest column in schema.sql stands for "db:setup has been run".
    const { rows } = await query(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'automations'
            AND column_name = 'use_product_image') AS ready`
    );
    if (rows[0]?.ready) return { ok: true };
    return { ok: false, ...describeDbError({ code: '42P01' }) };
  } catch (e) {
    const failure = describeDbError(e);
    console.error('health check failed:', failure.reason);
    return { ok: false, ...failure };
  }
}

export async function GET() {
  if (!last || Date.now() - last.at > REMEMBER_MS) {
    running ||= check()
      .then((result) => { last = { at: Date.now(), result }; })
      .finally(() => { running = null; });
    await running;
  }
  return NextResponse.json(last.result, {
    status: last.result.ok ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
