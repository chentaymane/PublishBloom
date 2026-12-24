// Dates worth posting about, worked out on the device: no API, key or quota.

const DAY = 86400000;
const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));

// The nth given weekday of a month (0 = Sunday).
function nth(y, month, weekday, n) {
  const first = utc(y, month, 1).getUTCDay();
  return utc(y, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

// Gregorian Easter (anonymous algorithm).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(y, Math.floor(n / 31), (n % 31) + 1);
}

const DATES = [
  ['New Year', (y) => utc(y, 1, 1), 'A fresh start for the new year', 'engage'],
  ['Valentine’s Day', (y) => utc(y, 2, 14), 'A thoughtful Valentine’s Day gift', 'promo'],
  ['International Women’s Day', (y) => utc(y, 3, 8), 'Celebrating the women who inspire us', 'engage'],
  ['First day of spring', (y) => utc(y, 3, 20), 'Something new for spring', 'promo'],
  ['Easter', easter, 'Ideas for the Easter weekend', 'promo'],
  ['Earth Day', (y) => utc(y, 4, 22), 'One small habit that wastes less', 'tips'],
  ['Mother’s Day (US)', (y) => nth(y, 5, 0, 2), 'A Mother’s Day gift she will use', 'promo'],
  ['World Environment Day', (y) => utc(y, 6, 5), 'How we make things with less waste', 'tips'],
  ['Father’s Day (US)', (y) => nth(y, 6, 0, 3), 'A Father’s Day gift he will not expect', 'promo'],
  ['First day of summer', (y) => utc(y, 6, 21), 'Made for long summer days', 'promo'],
  ['Friendship Day', (y) => utc(y, 7, 30), 'Tag the friend who would love this', 'engage'],
  ['Back to school', (y) => utc(y, 9, 1), 'Getting ready for back to school', 'tips'],
  ['World Teachers’ Day', (y) => utc(y, 10, 5), 'A thank-you for a favourite teacher', 'engage'],
  ['Halloween', (y) => utc(y, 10, 31), 'A little something for Halloween', 'engage'],
  ['Black Friday', (y) => new Date(nth(y, 11, 4, 4).getTime() + DAY), 'What to pick up this Black Friday', 'promo'],
  ['Small Business Saturday', (y) => new Date(nth(y, 11, 4, 4).getTime() + 2 * DAY), 'The people behind this small business', 'engage'],
  ['Christmas', (y) => utc(y, 12, 25), 'A Christmas gift that feels personal', 'promo'],
];

// Lunar dates move about eleven days a year, so they are read from the
// platform's own Islamic calendar. Local sightings can differ by a day.
const LUNAR = {
  '9-1': ['Ramadan begins', 'Making room for what matters this Ramadan', 'tips'],
  '10-1': ['Eid al-Fitr', 'An Eid gift for someone you love', 'promo'],
  '12-10': ['Eid al-Adha', 'Warm wishes and ideas for Eid al-Adha', 'engage'],
};

function lunarDates(from, days) {
  let format;
  try {
    format = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', { timeZone: 'UTC', month: 'numeric', day: 'numeric' });
    if (!format.resolvedOptions().calendar.startsWith('islamic')) return [];
  } catch { return []; }
  const found = [];
  for (let i = 0; i <= days; i++) {
    const at = new Date(from.getTime() + i * DAY);
    const part = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));
    const hit = LUNAR[`${part.month}-${part.day}`];
    if (hit) found.push({ name: hit[0], at, theme: hit[1], postType: hit[2] });
  }
  return found;
}

// The next occasions after `now`, soonest first.
export function upcomingIdeas(now = new Date(), { days = 75, limit = 6 } = {}) {
  const today = utc(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const fixed = [today.getUTCFullYear(), today.getUTCFullYear() + 1].flatMap((y) =>
    DATES.map(([name, on, theme, postType]) => ({ name, at: on(y), theme, postType })));
  return [...fixed, ...lunarDates(today, days)]
    .map((i) => ({ ...i, inDays: Math.round((i.at - today) / DAY), date: i.at.toISOString().slice(0, 10) }))
    .filter((i) => i.inDays >= 0 && i.inDays <= days)
    .sort((a, b) => a.inDays - b.inDays)
    .slice(0, limit)
    .map(({ at, ...idea }) => idea);
}
