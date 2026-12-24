import test from 'node:test';
import assert from 'node:assert/strict';
import { composeMessage, normaliseHashtags } from '../lib/content.js';
import { taggedLink, isLinkPreview } from '../lib/attribution.js';
import { cronHintFor, correctedScheduledAt } from '../lib/schedule.js';
import { parseCopy, buildPrompts, generateCopy } from '../lib/pipeline.js';
import { withUserKeys } from '../lib/keycontext.js';
import { modelFor, forgetModel, pinnedModel } from '../lib/models.js';
import { toCsv } from '../lib/csv.js';
import { aggregatorBaseUrl } from '../lib/platforms.js';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { connectionConfig, describeDbError, urlAdvice, urlProblem } from '../lib/dbconfig.js';
import { upcomingIdeas } from '../lib/ideas.js';
import { checkPost } from '../lib/postcheck.js';
import { toIcs } from '../lib/ics.js';
import { bestTimes } from '../lib/besttimes.js';

test('publishing avoids a repeated CTA, including punctuation differences', () => {
  const text = composeMessage({ caption: 'Your next project.\nGet it now — link in bio!', cta: 'Get it now – link in bio', hashtags: ['art', '#Art'] });
  assert.equal(text, 'Your next project.\nGet it now — link in bio!\n\n#art');
});
test('Facebook receives the product link; Instagram retains its caption CTA', () => {
  const content = { caption: 'A quieter evening.', cta: 'See the book', destinationUrl: 'https://shop.example/book' };
  assert.match(composeMessage(content, 'facebook'), /https:\/\/shop.example\/book/);
  assert.doesNotMatch(composeMessage(content, 'instagram'), /https:/);
});
test('hashtags are bounded, unique and support non-English text', () => {
  assert.equal(normaliseHashtags(['##Art', 'art', '#فن', 'kids craft', '']), '#Art #فن #kidscraft');
  assert.equal(normaliseHashtags(Array.from({ length: 15 }, (_, i) => `tag${i}`)).split(' ').length, 10);
});
test('attribution preserves campaigns and records the originating platform', () => {
  const url = new URL(taggedLink('https://shop.example/book?utm_campaign=launch#details', 'instagram', 12));
  assert.equal(url.searchParams.get('utm_source'), 'instagram');
  assert.equal(url.searchParams.get('utm_campaign'), 'launch');
  assert.equal(url.searchParams.get('utm_content'), '12');
  assert.equal(url.hash, '#details');
  assert.throws(() => taggedLink('javascript:alert(1)', 'facebook', 1));
});
test('link previews do not inflate visitor counts', () => {
  assert.equal(isLinkPreview(new Headers({ 'user-agent': 'facebookexternalhit/1.1' })), true);
  assert.equal(isLinkPreview(new Headers({ 'sec-purpose': 'prefetch' })), true);
  assert.equal(isLinkPreview(new Headers({ 'user-agent': 'Mozilla/5.0 Mobile Safari' })), false);
});
const hint = (timezone, times) => cronHintFor([{ enabled: true, timezone, times }], { now: new Date('2026-11-10T00:00:00Z') });
test('scheduler hints convert half-hour timezones to UTC', () => {
  const h = hint('Asia/Kolkata', ['09:00']);
  assert.equal(h.expression, '30,35,40 3 * * *');
  assert.equal(h.timezone, 'UTC');
});
test('retry windows cross midnight and DST offsets are included', () => {
  assert.equal(hint('UTC', ['23:58']).expression, '3,8,58 0,23 * * *');
  const hours = hint('America/New_York', ['09:00']).expression.split(' ')[1];
  assert.equal(hours, '13,14');
  assert.equal(cronHintFor([{ enabled: false, times: ['09:00'] }]), null);
});
test('future slots stored as UTC are aligned to Casablanca wall-clock time', () => {
  const now = new Date('2026-11-10T00:00:00Z');
  const post = { slot_key: '2026-11-10T04:00|instagram', scheduled_at: '2026-11-10T04:00:00Z' };
  const auto = { times: ['04:00'], timezone: 'Africa/Casablanca' };
  assert.equal(correctedScheduledAt(post, auto, now), '2026-11-10T03:00:00.000Z');
  assert.equal(correctedScheduledAt({ ...post, scheduled_at: '2026-11-10T03:00:00Z' }, auto, now), null);
  assert.equal(correctedScheduledAt(post, auto, new Date('2026-11-10T05:00:00Z')), null);
  assert.equal(correctedScheduledAt(post, { ...auto, times: ['09:00'] }, now), null);
});
test('malformed AI responses never become public captions', () => {
  for (const raw of ['not JSON', 'null', '[]', '{"caption": {"oops":true}}', '{"caption":" "}']) {
    assert.throws(() => parseCopy(raw, 'Book'));
  }
  const copy = parseCopy('```json\n{"caption":"Try a new page","hashtags":["art","Art"],"pin_description":"' + 'a'.repeat(600) + '"}\n```', 'Book');
  assert.equal(copy.hashtags, '#art');
  assert.equal(copy.pinDescription.length, 480);
});
test('missing video scenes fall through to the next configured writer', async () => {
  const originalFetch = globalThis.fetch;
  const providers = [];
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'gpt-4o-mini' }] });
    providers.push(String(url));
    if (String(url).includes('groq')) return Response.json({ choices: [{ message: { content: '{"caption":"Incomplete"}' } }] });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ caption: 'Start here', scenes: [
      { narration: 'First step', image_prompt: 'A book' }, { narration: 'Second step', image_prompt: 'A page' },
    ] }) } }] });
  };
  try {
    const result = await withUserKeys(null, () => generateCopy(buildPrompts({ theme: 'Book', format: 'video' }), 'Book'), { groq: 'test-video-key', openai: 'test-video-key' });
    assert.equal(result.provider, 'openai');
    assert.equal(result.scenes.length, 2);
    assert.equal(providers.length, 2);
  } finally { globalThis.fetch = originalFetch; }
});
test('one restricted credential cannot poison another credential’s model cache', async () => {
  const originalFetch = globalThis.fetch;
  const originalOverride = process.env.GROQ_MODEL;
  globalThis.fetch = async (_url, options) => Response.json({ data: [{ id: options.headers.Authorization.endsWith('key-a') ? 'llama-3.1-8b' : 'openai/gpt-oss-120b' }] });
  try {
    delete process.env.GROQ_MODEL;
    assert.equal(await withUserKeys(null, () => modelFor('groq'), { groq: 'key-a' }), 'llama-3.1-8b');
    assert.equal(await withUserKeys(null, () => modelFor('groq'), { groq: 'key-b' }), 'openai/gpt-oss-120b');
    process.env.GROQ_MODEL = 'retired-model';
    await withUserKeys(null, () => forgetModel('groq'), { groq: 'key-a' });
    assert.equal((await withUserKeys(null, () => pinnedModel('groq'), { groq: 'key-a' })).rejected, true);
    assert.equal(await withUserKeys(null, () => modelFor('groq'), { groq: 'key-b' }), 'retired-model');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOverride === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = originalOverride;
  }
});

test('fast Groq model gets a bounded request and can fail over to the free router', async () => {
  const originalFetch = globalThis.fetch;
  const previousGroqModel = process.env.GROQ_MODEL;
  const previousOpenRouterModel = process.env.OPENROUTER_MODEL;
  const requests = [];
  delete process.env.GROQ_MODEL;
  process.env.OPENROUTER_MODEL = 'paid-model';
  globalThis.fetch = async (url, { body, signal }) => {
    assert.ok(signal);
    if (String(url).endsWith('/models')) {
      return Response.json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'openai/gpt-oss-20b' }] });
    }
    requests.push(JSON.parse(body));
    if (String(url).includes('groq')) return Response.json({ error: { message: 'Quota exhausted' } }, { status: 429 });
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    return Response.json({ choices: [{ message: { content: '{"caption":"One page at a time."}' } }] });
  };
  try {
    const copy = await withUserKeys(null, () => generateCopy(buildPrompts({ theme: 'Book' }), 'Book'), {
      groq: 'test-fast-writer', openrouter: 'test-free-fallback',
    });
    assert.equal(copy.provider, 'openrouter');
    assert.deepEqual(requests.map((r) => r.model), ['openai/gpt-oss-20b', 'openrouter/free']);
    assert.equal(requests[0].reasoning_effort, 'low');
    assert.equal(requests[0].max_completion_tokens, 1400);
    assert.equal(requests[1].max_tokens, 1400);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousGroqModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = previousGroqModel;
    if (previousOpenRouterModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = previousOpenRouterModel;
  }
});

test('the writer switches to a different model after retirement', async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url, { body }) => {
    if (String(url).endsWith('/models')) {
      return Response.json({ data: [{ id: 'openai/gpt-oss-20b' }, { id: 'openai/gpt-oss-120b' }] });
    }
    const { model } = JSON.parse(body);
    requested.push(model);
    if (model === 'openai/gpt-oss-20b') {
      return Response.json({ error: { message: 'model_not_found' } }, { status: 404 });
    }
    return Response.json({ choices: [{ message: { content: '{"caption":"Make space to create."}' } }] });
  };
  try {
    await withUserKeys(null, () => generateCopy(buildPrompts({ theme: 'Book' }), 'Book'), { groq: 'test-retired' });
    assert.deepEqual(requested, ['openai/gpt-oss-20b', 'openai/gpt-oss-120b']);
  } finally { globalThis.fetch = originalFetch; }
});

test('post history CSV preserves punctuation and disables spreadsheet formulas', () => {
  assert.equal(
    toCsv([['Caption', 'Clicks'], ['a, "quote"\nnext line', 2], ['  =1+1', 0], ['@handle', 1]]),
    '\ufeff"Caption","Clicks"\r\n"a, ""quote""\nnext line",2\r\n"\'  =1+1",0\r\n"\'@handle",1\r\n'
  );
});

test('aggregated OAuth returns to either configured host and rejects unknown hosts', () => {
  const before = { APP_BASE_URL: process.env.APP_BASE_URL, PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL };
  process.env.APP_BASE_URL = 'https://joinpostly.vercel.app';
  process.env.PUBLIC_SITE_URL = 'https://publishbloom.com';
  try {
    assert.equal(aggregatorBaseUrl('https://publishbloom.com/api/zernio/callback'), 'https://publishbloom.com');
    assert.equal(aggregatorBaseUrl('https://joinpostly.vercel.app/api/aggregator/callback'), 'https://joinpostly.vercel.app');
    assert.equal(aggregatorBaseUrl('https://publishbloom.com.example.invalid/'), 'https://joinpostly.vercel.app');
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Supabase URLs connect whatever sslmode says, and other hosts keep verification', () => {
  const ssl = (url, options) => connectionConfig(url, { ca: undefined, ...options }).ssl;
  const supabase = 'postgresql://postgres.ref:p%23w@aws-0-eu-west-1.pooler.supabase.com:6543/postgres';
  for (const q of ['', '?sslmode=require', '?sslmode=no-verify&pgbouncer=true']) {
    assert.deepEqual(ssl(supabase + q), { rejectUnauthorized: false });
  }
  // What pg itself resolves, since it is what used to override the option.
  const client = new pg.Client(connectionConfig(`${supabase}?sslmode=require`, { ca: undefined }));
  assert.equal(client.connectionParameters.ssl.rejectUnauthorized, false);
  assert.equal(client.connectionParameters.password, 'p#w');
  assert.deepEqual(ssl(`${supabase}?sslmode=verify-full`), { rejectUnauthorized: true });
  assert.deepEqual(ssl(supabase, { ca: 'A\\nB' }), { ca: 'A\nB', rejectUnauthorized: true });
  assert.deepEqual(ssl('postgres://u:p@ep-x.neon.tech/db?sslmode=require'), { rejectUnauthorized: true });
  assert.equal(ssl('postgres://u:p@localhost:5432/db'), false);
  assert.equal(ssl('postgres://u:p@db:5432/db'), false);
  assert.notEqual(ssl('postgres://u:localhost@ep-x.neon.tech/db'), false);
});

test('database failures are explained without leaking connection details', () => {
  const reason = (e) => describeDbError(e).reason;
  assert.equal(reason({ code: 'SELF_SIGNED_CERT_IN_CHAIN', message: 'self-signed certificate in certificate chain' }), 'certificate');
  assert.equal(reason({ code: 'XX000', message: 'Tenant or user not found' }), 'paused_or_missing');
  assert.equal(reason({ code: '28P01' }), 'bad_password');
  assert.equal(reason({ code: '42P01' }), 'missing_schema');
  assert.equal(reason({ message: 'MaxClientsInSessionMode: max clients reached' }), 'too_many_connections');
  assert.equal(reason({ errors: [{ code: 'ENETUNREACH' }] }), 'ipv6_only');
  assert.doesNotMatch(describeDbError({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND db.secretref.supabase.co' }).message, /secretref/);
  assert.equal(urlProblem('postgresql://postgres:[YOUR-PASSWORD]@db.x.supabase.co/postgres').reason, 'bad_url');
  assert.equal(urlProblem('postgres://u:p@localhost/db'), null);
  assert.match(urlAdvice('postgres://u:p@db.x.supabase.co:5432/postgres'), /6543/);
});

test('every table in the schema is closed to the Supabase Data API', () => {
  const sql = readFileSync(new URL('../lib/schema.sql', import.meta.url), 'utf8');
  const created = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]).sort();
  const closed = [...sql.match(/FOREACH t IN ARRAY ARRAY\[([^\]]+)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(closed, created);
});

test('ideas are upcoming, ordered, and computed for moving dates', () => {
  const find = (now, name) => upcomingIdeas(new Date(now), { days: 366, limit: 99 }).find((i) => i.name === name)?.date;
  assert.equal(find('2027-01-02T12:00:00', 'Easter'), '2027-03-28');
  assert.equal(find('2027-01-02T12:00:00', 'Black Friday'), '2027-11-26');
  assert.equal(find('2027-01-02T12:00:00', 'Mother’s Day (US)'), '2027-05-09');
  assert.match(find('2027-01-02T12:00:00', 'Ramadan begins'), /^2027-02-0[789]$/);
  const next = upcomingIdeas(new Date('2026-12-24T12:00:00'));
  assert.deepEqual([next[0].name, next[0].inDays, next[1].name], ['Christmas', 1, 'New Year']);
});

test('post checks catch length, links and missing hashtags', () => {
  const failing = (p) => checkPost(p).filter((c) => !c.ok).map((c) => c.text).join('|');
  assert.equal(failing({ platform: 'instagram', caption: 'Which would you pick?', hashtags: '#art #print' }), '');
  assert.match(failing({ platform: 'instagram', caption: 'See https://a.example', cta: 'Go', hashtags: '#a' }), /link in bio/);
  assert.match(failing({ platform: 'x', caption: 'a'.repeat(300), cta: 'Go', hashtags: '#a' }), /Too long/);
  assert.match(failing({ platform: 'linkedin', caption: 'Hello', cta: 'Go' }), /hashtags/);
  assert.match(failing({ platform: 'pinterest', pin_title: 'A good long title', pin_description: 'x'.repeat(60) }), /no link/);
});

test('calendar export escapes text and folds long lines by bytes', () => {
  const ics = toIcs([{ id: 7, platform: 'instagram', status: 'draft', scheduled_at: '2027-01-02T09:30:00Z',
    title: 'Tea, cake; more', text: 'Line one\nفن '.repeat(20) }], { baseUrl: 'https://app.example/' });
  assert.match(ics, /DTSTART:20270102T093000Z\r\n/);
  assert.match(ics, /SUMMARY:Needs approval: instagram: Tea\\, cake\\; more/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75 && !l.includes('\n')));
  assert.match(ics.replace(/\r\n /g, ''), /https:\/\/app\.example\/schedule\?post=7/);
});

test('best times use the viewer’s zone and wait for enough clicks', () => {
  const rows = [{ hour: '2027-01-04T23:00:00Z', clicks: 15 }, { hour: '2027-01-05T09:00:00Z', clicks: 5 }];
  const paris = bestTimes(rows, 'Europe/Paris');
  assert.deepEqual(paris.hours[0], { label: '00:00', clicks: 15 });
  assert.deepEqual(paris.days, [{ label: 'Tuesday', clicks: 20 }]);
  assert.deepEqual(bestTimes(rows.slice(1), 'not/a-zone'), { total: 5, needed: 15, hours: [], days: [] });
});
