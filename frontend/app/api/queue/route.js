import { NextResponse } from 'next/server';
import { query } from '../../../lib/db';
import { currentUserId } from '../../../lib/auth';
import { PLATFORMS } from '../../../lib/platforms';
import { toCsv } from '../../../lib/csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Posts as lists, for the Schedule page's tabs.
//
//   (default)        — what needs the user: drafts, failures, unconfirmed
//                      publishes, plus everything scheduled
//   ?view=published  — what has gone out, newest first, with its clicks
export async function GET(request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: 'not authenticated' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const view = params.get('view');

  if (view === 'published') {
    const platform = params.get('platform') || '';
    if (platform && !Object.hasOwn(PLATFORMS, platform)) {
      return NextResponse.json({ error: 'unknown platform' }, { status: 400 });
    }
    const search = (params.get('search') || '').trim().slice(0, 120);
    const csv = params.get('format') === 'csv';
    const offset = csv ? 0 : Math.min(100000, Math.max(0, Math.trunc(Number(params.get('offset'))) || 0));
    const limit = csv ? 5000 : 60;
    const { rows } = await query(
      `SELECT q.*, p.name AS product_name, a.name AS automation_name,
              COALESCE(q.last_attempt_at, q.updated_at) AS at,
              (SELECT count(*)::int FROM link_clicks c WHERE c.post_id = q.id AND c.user_id = q.user_id) AS clicks
         FROM queued_posts q
         LEFT JOIN products p ON p.id = q.product_id AND p.user_id = q.user_id
         LEFT JOIN automations a ON a.id = q.automation_id AND a.user_id = q.user_id
        WHERE q.user_id = $1 AND q.status = 'published'
          AND ($2 = '' OR q.platform = $2)
          AND ($3 = '' OR strpos(lower(concat_ws(' ', p.name, a.name, q.theme, q.pin_title, q.caption)), lower($3)) > 0)
        ORDER BY at DESC, q.id DESC
        LIMIT $4 OFFSET $5`,
      [userId, platform, search, csv ? limit : limit + 1, offset]
    );
    if (csv) {
      return new Response(toCsv([
        ['Published at (UTC)', 'Platform', 'Product', 'Automation', 'Theme', 'Title', 'Caption', 'Post URL', 'Tracked clicks'],
        ...rows.map((p) => [p.at, p.platform, p.product_name, p.automation_name, p.theme, p.pin_title,
          p.caption, p.platform_post_url, p.clicks]),
      ]), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="publishbloom-published.csv"',
          'Cache-Control': 'private, no-store',
        },
      });
    }
    return NextResponse.json({
      posts: rows.slice(0, limit),
      nextOffset: rows.length > limit && offset + limit <= 100000 ? offset + limit : null,
    });
  }

  const { rows } = await query(
    `SELECT q.*, p.name AS product_name, a.name AS automation_name,
            COALESCE(a.enabled = false, false) AS automation_paused,
            q.scheduled_at AS at
       FROM queued_posts q
       LEFT JOIN products p ON p.id = q.product_id
       LEFT JOIN automations a ON a.id = q.automation_id
      WHERE q.user_id = $1 AND q.status IN ('draft','scheduled','failed','unconfirmed')
      ORDER BY q.id DESC LIMIT 100`,
    [userId]
  );
  return NextResponse.json({ posts: rows });
}
