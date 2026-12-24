// How to connect to Postgres, and what a failed connection means in words.
//
// Shared by the app and the setup scripts so they cannot disagree: a database
// that `npm run db:setup` reaches is one the app reaches too.

const SSL_PARAMS = ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'];

function parse(raw) {
  try { return new URL(raw); } catch { return null; }
}

function isLocalHost(host) {
  const h = host.replace(/^\[|\]$/g, '');
  // A name without a dot is a container or LAN name ("db"), never a managed host.
  return h === 'localhost' || h === '::1' || /^127\./.test(h) || !/[.:]/.test(h);
}

export function isSupabaseHost(host) {
  return /\.supabase\.(co|com)$/i.test(host || '');
}

export function isSupabaseUrl(raw) {
  return isSupabaseHost(parse(raw)?.hostname);
}

// Options for pg.Pool / pg.Client.
//
// `pg` lets sslmode in the URL silently replace the `ssl` option, and reads
// "require" as "verify against the public authorities". Supabase signs its
// certificates with its own authority, so its URLs then fail with "self-signed
// certificate in certificate chain". The mode is therefore decided here and
// removed from the URL, leaving one source of truth.
export function connectionConfig(raw, { ca = process.env.DATABASE_CA_CERT } = {}) {
  const value = String(raw || '').trim();
  const url = parse(value);
  if (!url) return { connectionString: value };

  const mode = (url.searchParams.get('sslmode') || '').toLowerCase();
  // Certificate files named in the URL need pg's own handling.
  if (url.searchParams.has('sslrootcert') || url.searchParams.has('sslcert')) {
    return { connectionString: value };
  }

  let ssl;
  if (mode === 'disable' || (!mode && isLocalHost(url.hostname))) ssl = false;
  // Hosting dashboards often store a multi-line certificate with literal \n.
  else if (ca) ssl = { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true };
  else if (mode.startsWith('verify')) ssl = { rejectUnauthorized: true };
  // Other hosts keep the verification that sslmode=require already gave them.
  else ssl = { rejectUnauthorized: Boolean(mode) && mode !== 'no-verify' && !isSupabaseHost(url.hostname) };

  for (const p of SSL_PARAMS) url.searchParams.delete(p);
  return { connectionString: url.toString(), ssl };
}

// Mistakes visible in the URL itself, before any connection is tried.
export function urlProblem(raw) {
  const value = String(raw || '').trim();
  if (!value) return { reason: 'not_configured', message: 'DATABASE_URL is not set.' };
  if (/\[?YOUR-PASSWORD\]?/i.test(value)) {
    return { reason: 'bad_url', message: 'DATABASE_URL still contains the [YOUR-PASSWORD] placeholder. Replace it, brackets included, with the database password.' };
  }
  const url = parse(value);
  if (!url || !/^postgres(ql)?:$/.test(url.protocol)) {
    return { reason: 'bad_url', message: 'DATABASE_URL is not a valid postgres:// address. If the password contains characters such as # / ? or @, percent-encode them (# becomes %23).' };
  }
  return null;
}

// Advice that is worth printing even when the connection works.
export function urlAdvice(raw) {
  const url = parse(String(raw || '').trim());
  if (!url || !isSupabaseHost(url.hostname)) return null;
  if (/^db\./.test(url.hostname)) {
    return 'This is Supabase’s direct address, which is IPv6-only by default. Vercel cannot reach it: use the Transaction pooler address (port 6543) there.';
  }
  if (/\.pooler\./.test(url.hostname) && (url.port || '5432') === '5432') {
    return 'This is Supabase’s Session pooler, which allows few clients at once. On Vercel use the Transaction pooler address (port 6543).';
  }
  return null;
}

const FAILURES = [
  // First match wins; the specific causes come before the general ones.
  ['paused_or_missing', /tenant or user not found|tenant.*not found/i,
    'The database project was not recognised. On Supabase, check the project is not paused, and that the user is postgres.<project-ref> with the region from Connect → Transaction pooler.'],
  ['bad_password', /28P01|28000|password authentication failed|SASL/i,
    'The database rejected the username or password in DATABASE_URL.'],
  ['too_many_connections', /53300|too many (clients|connections)|max ?clients|EMAXCONN/i,
    'The database has no free connections. On Supabase use the Transaction pooler address (port 6543).'],
  ['quota', /quota|exceeded the .*(limit|allowance)|compute time/i,
    'The database plan’s allowance has been used up. Check usage in the database dashboard.'],
  ['certificate', /self.signed|SELF_SIGNED|UNABLE_TO_VERIFY|unable to (verify|get)|CERT_|certificate/i,
    'The database’s TLS certificate could not be verified. Check sslmode in DATABASE_URL and DATABASE_CA_CERT.'],
  ['missing_schema', /42P01|42703|(relation|column) .* does not exist/i,
    'The database tables are missing or out of date. Run npm run db:setup.'],
  ['ipv6_only', /ENETUNREACH|EHOSTUNREACH/i,
    'The database address is not reachable from this network. Supabase’s direct address is IPv6-only: use the pooler address instead.'],
  ['unknown_host', /ENOTFOUND|EAI_AGAIN/i,
    'The database host was not found. The project may be paused or deleted, the address mistyped, or the address IPv6-only (use the Supabase pooler address).'],
  ['unreachable', /ECONNREFUSED|ETIMEDOUT|ECONNRESET|EPIPE|timeout|terminated|connection error/i,
    'The database did not answer. It may be paused, starting up or blocked by a firewall.'],
];

// { reason, message } for a connection or query error. Messages are fixed
// text: the raw error can carry the host and user, so it is never passed on.
export function describeDbError(error) {
  const nested = Array.isArray(error?.errors) ? error.errors : [];   // AggregateError from dual-stack DNS
  const text = [error, ...nested].map((e) => `${e?.code || ''} ${e?.message || ''}`).join(' ');
  for (const [reason, re, message] of FAILURES) if (re.test(text)) return { reason, message };
  return { reason: 'error', message: 'The database reported an unexpected error. See the server log.' };
}
