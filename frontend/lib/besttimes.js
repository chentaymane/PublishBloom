import { safeTimezone } from './schedule.js';

// Fewer clicks than this say more about luck than about timing.
export const MIN_CLICKS = 20;

// When this account's own audience clicks, from hourly counts, in the viewer's
// time zone. `rows` is [{ hour: Date|string, clicks }].
export function bestTimes(rows, tz, { top = 3 } = {}) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTimezone(tz), weekday: 'long', hour: '2-digit', hourCycle: 'h23',
  });
  const hours = new Map();
  const days = new Map();
  let total = 0;
  for (const r of rows) {
    const n = Number(r.clicks) || 0;
    const part = Object.fromEntries(format.formatToParts(new Date(r.hour)).map((p) => [p.type, p.value]));
    hours.set(part.hour, (hours.get(part.hour) || 0) + n);
    days.set(part.weekday, (days.get(part.weekday) || 0) + n);
    total += n;
  }
  const rank = (map) => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, top).map(([label, clicks]) => ({ label, clicks }));
  return {
    total,
    needed: Math.max(0, MIN_CLICKS - total),
    hours: total >= MIN_CLICKS ? rank(hours).map((h) => ({ ...h, label: `${h.label}:00` })) : [],
    days: total >= MIN_CLICKS ? rank(days) : [],
  };
}
