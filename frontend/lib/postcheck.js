import { composeMessage, normaliseHashtags } from './content.js';

// Longest text each platform accepts in one post.
const LIMITS = { instagram: 2200, facebook: 63206, linkedin: 3000, tiktok: 2200, x: 280 };

// A free, instant read of a post before it goes out. Plain rules rather than
// an invented score: each check says what it looked at and how to fix it.
export function checkPost(post) {
  const text = (v) => String(v || '').trim();
  const checks = [];
  const add = (ok, good, fix) => checks.push({ ok: Boolean(ok), text: ok ? good : fix });

  if (post.platform === 'pinterest') {
    const title = text(post.pin_title);
    const description = text(post.pin_description);
    add(title.length >= 15 && title.length <= 100, 'Title is a good length',
      title ? 'Make the title 15 to 100 characters' : 'Add a title: it is what people search');
    add(description.length >= 50 && description.length <= 500, 'Description is a good length',
      'Make the description 50 to 500 characters');
    add(text(post.destination_url), 'The Pin links somewhere', 'This Pin has no link, so it cannot bring visitors');
    return checks;
  }

  const caption = text(post.caption);
  const message = composeMessage({ ...post, destinationUrl: post.destination_url }, post.platform);
  const length = Array.from(message).length;
  const limit = LIMITS[post.platform] || 2200;
  const opening = caption.split('\n')[0];
  const tags = normaliseHashtags(post.hashtags).split(' ').filter(Boolean).length;

  add(caption && length <= limit, `Fits the limit (${length} of ${limit} characters)`,
    caption ? `Too long by ${length - limit} characters` : 'Write a caption');
  add(opening && Array.from(opening).length <= 125, 'The opening line is short enough to read before “more”',
    'Shorten the first line to 125 characters so it is not cut off');
  add(/[?؟？]/.test(caption) || text(post.cta), 'Gives people something to do',
    'Ask a question or add a call to action');
  add(tags >= 1 && tags <= 5, `${tags} hashtag${tags === 1 ? '' : 's'}`,
    tags ? 'Keep the 5 most relevant hashtags' : 'Add 1 to 5 relevant hashtags');
  if (['instagram', 'tiktok'].includes(post.platform)) {
    add(!/https?:\/\/|www\./i.test(`${caption} ${text(post.cta)}`), 'No unclickable links in the caption',
      'Links are not clickable here: say “link in bio” instead');
  }
  add((caption.match(/[!！]/g) || []).length <= 2, 'Calm punctuation', 'Use at most 2 exclamation marks');
  return checks;
}
