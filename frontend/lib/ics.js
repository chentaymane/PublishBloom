// Upcoming posts as an iCalendar file (RFC 5545), which Google Calendar,
// Apple Calendar and Outlook all import for free.

const escape = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/\r?\n|\r/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (v) => new Date(v).toISOString().replace(/[-:]|\.\d{3}/g, '');

// Lines are limited to 75 bytes; never split inside a character.
function fold(line) {
  const out = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (bytes + size > 75) { out.push(current); current = ' '; bytes = 1; }
    current += ch;
    bytes += size;
  }
  return [...out, current].join('\r\n');
}

export function toIcs(posts, { now = new Date(), baseUrl = '' } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PublishBloom//Schedule//EN', 'CALSCALE:GREGORIAN'];
  for (const p of posts) {
    const url = baseUrl ? `${baseUrl.replace(/\/$/, '')}/schedule?post=${p.id}` : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:post-${p.id}@publishbloom`,   // stable, so importing again updates
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(p.scheduled_at)}`,
      'DURATION:PT15M',
      `SUMMARY:${escape(`${p.status === 'draft' ? 'Needs approval: ' : ''}${p.platform}: ${p.title || 'Post'}`)}`,
      `DESCRIPTION:${escape([p.text, url].filter(Boolean).join('\n\n'))}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
