// Which model each provider should actually be asked for.
//
// PublishBloom hardcoded `llama-3.3-70b-versatile` for Groq. Providers retire models
// on their own schedule, and when that one went the app did not degrade — every
// single generation failed with "the model does not exist", on every platform,
// for as long as nobody looked. A pinned model is a scheduled outage.
//
// So the model is resolved at call time: ask the provider what it currently
// serves, keep the best match from a preference list, and remember it. An
// explicit env override still wins, for a deployment that wants to pin.

import { keyFor } from './keycontext.js';
import { createHash } from 'node:crypto';

// Preference order per provider, best first. These are matched as prefixes
// against whatever the provider reports, so a dated variant
// (`gpt-4o-mini-2024-07-18`) still matches `gpt-4o-mini`.
const PREFERRED = {
  groq: [
    'openai/gpt-oss-20b',
    'openai/gpt-oss-120b',
    'qwen/qwen3',
    'llama-3.3-70b',
    'llama-3.1-8b',
  ],
  openai: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4.1'],
  gemini: ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'],
  anthropic: ['claude-sonnet-4-5', 'claude-3-5-sonnet', 'claude-3-5-haiku'],
};

// Used when discovery is impossible (no listing endpoint, or the call fails).
// Never the only line of defence — the caller retries on a model error.
const FALLBACK = {
  groq: 'openai/gpt-oss-20b',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-3.1-flash-lite',
  anthropic: 'claude-sonnet-4-5',
};

const ENV_OVERRIDE = {
  groq: 'GROQ_MODEL',
  openai: 'OPENAI_MODEL',
  gemini: 'GEMINI_MODEL',
  anthropic: 'ANTHROPIC_MODEL',
};

// Providers that expose an OpenAI-style /models listing.
const LIST_URL = {
  groq: 'https://api.groq.com/openai/v1/models',
  openai: 'https://api.openai.com/v1/models',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models',
};

// Models that exist but cannot write a caption: speech, moderation, embeddings.
const NOT_A_WRITER = /whisper|tts|guard|embed|moderation|vision-only|orpheus|distil|image|audio|realtime|transcri|compound|computer-use/i;

// Resolved model per provider, cached for the life of the lambda. Discovery is
// one extra request; doing it on every post would be wasteful, and doing it
// once per cold start is not.
const cache = new Map();

// Providers whose env override has already been rejected by the API. An
// override is a preference, not a promise: GROQ_MODEL outlived the model it
// named, and honouring it forever turned a one-line env var into a total
// outage. Once the provider says the pinned model is gone, we stop asking.
const rejectedOverride = new Set();

// Availability belongs to a credential: one customer's restricted key must
// never poison another customer's model choice on a shared warm instance.
async function scopeFor(kind) {
  const key = await keyFor(kind);
  const fingerprint = createHash('sha256').update(key || '').digest('hex');
  return `${kind}:${fingerprint}`;
}

async function listModels(kind, signal) {
  const url = LIST_URL[kind];
  if (!url) return null;
  const key = await keyFor(kind);
  if (!key) return null;
  try {
    const res = await fetch(url, {
      headers: kind === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` },
      signal: AbortSignal.any([AbortSignal.timeout(3500), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const models = kind === 'gemini'
      ? (json.models || []).filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
          .map((m) => m.name?.replace(/^models\//, ''))
      : (json.data || []).map((m) => m.id);
    const ids = models.filter((id) => id && !NOT_A_WRITER.test(id));
    return ids.length ? ids : null;
  } catch {
    return null;
  }
}

// The best available model for a provider.
export async function modelFor(kind, { signal, exclude } = {}) {
  // This route always picks a free endpoint. A deployment override cannot
  // send an OpenRouter key to a paid model.
  if (kind === 'openrouter') return 'openrouter/free';
  const scope = await scopeFor(kind);
  const override = process.env[ENV_OVERRIDE[kind]];
  if (override && override !== exclude && !rejectedOverride.has(scope)) return override;
  const cached = cache.get(scope);
  if (cached && cached.until > Date.now() && cached.model !== exclude) return cached.model;

  const available = (await listModels(kind, signal))?.filter((id) => id !== exclude);
  let chosen = FALLBACK[kind] === exclude ? undefined : FALLBACK[kind];

  if (available?.length) {
    const preferred = PREFERRED[kind] || [];
    const hit =
      preferred.map((p) => available.find((id) => id.startsWith(p))).find(Boolean) ||
      // Nothing preferred is served any more: rather than fail, take whatever
      // the provider does offer. A working unfamiliar model beats no post.
      available[0];
    if (hit) chosen = hit;
  }

  if (cache.size >= 200) cache.delete(cache.keys().next().value);
  if (chosen && !signal?.aborted) {
    cache.set(scope, { model: chosen, until: Date.now() + (available?.length ? 3600000 : 60000) });
  }
  return chosen;
}

// Drop the rejected model so the next attempt can discover a different one.
export async function forgetModel(kind, model = process.env[ENV_OVERRIDE[kind]]) {
  const scope = await scopeFor(kind);
  cache.delete(scope);
  // If a pinned model is what just failed, stop trusting the pin.
  if (model && model === process.env[ENV_OVERRIDE[kind]]) {
    if (rejectedOverride.size >= 200) rejectedOverride.delete(rejectedOverride.values().next().value);
    rejectedOverride.add(scope);
  }
}

// What the deployment pinned, and whether the provider still serves it. Used by
// the settings page to say "GROQ_MODEL names a model that no longer exists"
// rather than leaving the operator to infer it from a failed post.
export async function pinnedModel(kind) {
  const value = process.env[ENV_OVERRIDE[kind]] || null;
  return value ? { envVar: ENV_OVERRIDE[kind], value, rejected: rejectedOverride.has(await scopeFor(kind)) } : null;
}

// True when this error means "that model is gone", as opposed to a bad key,
// a rate limit, or a network problem — the only case worth rediscovering for.
export function isModelError(message) {
  return /does not exist|do not have access|model_not_found|unknown model|deprecated|decommission|invalid model/i
    .test(String(message || ''));
}

export { PREFERRED as MODEL_PREFERENCES };
