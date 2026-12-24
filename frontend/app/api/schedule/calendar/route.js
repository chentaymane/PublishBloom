import { NextResponse } from 'next/server';
import { query } from '../../../../lib/db';
import { currentUserId } from '../../../../lib/auth';
import { toIcs } from '../../../../lib/ics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The user's upcoming posts as a calendar file.
export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const { rows } = await query(
    `SELECT q.id, q.platform, q.status, q.scheduled_at,
            COALESCE(NULLIF(q.pin_title, ''), p.name, q.theme) AS title,
            COALESCE(NULLIF(q.caption, ''), q.pin_description) AS text
       FROM queued_posts q
       LEFT JOIN products p ON p.id = q.product_id AND p.user_id = q.user_id
      WHERE q.user_id = $1 AND q.status IN ('scheduled','draft') AND q.scheduled_at > now()
      ORDER BY q.scheduled_at LIMIT 500`,
    [userId]
  );
  return new Response(toIcs(rows, { baseUrl: process.env.APP_BASE_URL || '' }), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="publishbloom-schedule.ics"',
      'Cache-Control': 'private, no-store',
    },
  });
}
