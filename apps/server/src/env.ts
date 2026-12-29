/**
 * Environment, validated once at boot.
 *
 * The server refuses to start when a required variable is absent, rather than
 * failing at the first request that needs it (STE-51).
 *
 * The reason is a specific, observed failure. Railway's rollback restores the
 * deployment's snapshot — image *and* variables — so rolling back past the point
 * where a variable was added yields a running process without it, **while the
 * Variables tab still lists it**. The UI shows a variable the process does not
 * have and nothing warns you. With `healthcheckPath: /api/health` already set in
 * railway.json, exiting on a missing variable turns that into a failed deployment
 * within seconds instead of data errors an hour later, traced back to a rollback
 * everyone has forgotten about.
 *
 * Same idiom as row-level security being asserted rather than trusted: make the
 * invisible failure loud.
 */

type Spec = { name: string; required: boolean; why: string }

// Required means "this build reads it". Variables for slices not yet built are
// listed as not-required deliberately — demanding a key nothing uses would block
// boot for no reason and teach everyone to work around this check.
//
// The Fantasy Football IQ projections feed is absent from this list on purpose:
// it is unauthenticated public HTTPS, two static files under
// fantasyfootballiq.app/data/, and there is no key to declare. Verified by live
// fetch 2026-09-09. See architecture.md §10 — do not add one back.
const SPEC: Spec[] = [
  { name: 'SUPABASE_URL', required: true, why: 'Auth and every database read.' },
  { name: 'SUPABASE_ANON_KEY', required: true, why: 'Sending and verifying the six-digit code.' },
  {
    name: 'SUPABASE_SERVICE_KEY',
    required: true,
    why: 'Reference tables and the session table. Never user data — see ADR 0007.',
  },
  // **Corrected 2026-09-16.** This said "Signing the session cookie" from slice 1
  // and was false the whole time: the session cookie is 32 random bytes and is
  // signed by nothing. The variable was required at boot and read by no code at
  // all. Slice 10 is what finally reads it, and a declared reason that is not
  // true is worse than none — it stops anyone asking what the variable is for.
  {
    name: 'SESSION_COOKIE_SECRET',
    required: true,
    why: 'Keys the throttle subject digests and signs the team-link confirmation token (F7-AC-06, F7-AC-14).',
  },
  // Read by the model module in production (ADR 0008), and still not required:
  // it must be absent locally, where the Claude Code session authenticates, so
  // requiring it would block every local boot. A production run without it fails
  // its model calls, records them as failed on the run, and falls back to code.
  {
    name: 'ANTHROPIC_API_KEY',
    required: false,
    why: 'Production model calls, sent directly to the Messages API (ADR 0008, amended). Absent locally by rule.',
  },
  { name: 'ANTHROPIC_MODEL_FILTER', required: false, why: 'Overrides the pinned proposal model. Absent means claude-haiku-4-5.' },
  { name: 'ANTHROPIC_MODEL_REASON', required: false, why: 'Overrides the pinned reasoning model. Absent means claude-sonnet-5.' },
  { name: 'ANTHROPIC_MODEL_PARSE', required: false, why: 'Overrides the pinned screenshot-reading model. Absent means claude-sonnet-5. Separate from the filter override since 2026-09-16: while both were Haiku they shared one, and a value set there would have silently swallowed the move to Sonnet.' },
  { name: 'MODEL_MODE', required: false, why: '`mock` forces the no-spend path (ADR 0008). Anything else is live.' },
  { name: 'SHOWCASE', required: false, why: '`1` replaces the projections feed with sample figures, for screenshots. Refused anywhere but the dev database.' },
  { name: 'POSTHOG_KEY', required: false, why: 'Analytics.' },
  // Not required: absent means 8787, which is a working default rather than a
  // fault. Declared so /api/health can answer "what port is this on" without
  // anyone opening the Railway dashboard — the question that prompted this.
  { name: 'PORT', required: false, why: 'Injected by Railway. Absent means the 8787 fallback.' },
]

export type Env = {
  supabaseUrl: string
  supabaseAnonKey: string
  supabaseServiceKey: string
  sessionCookieSecret: string
  port: number
  commit: string
  isProduction: boolean
  /** Sample projections stand in for the feed, and every screen says so. */
  showcase: boolean
}

/**
 * The dev Supabase project — the only database sample figures may be written to.
 * Not a secret; it is a public hostname. `scripts/projects.mjs` owns the value and
 * a test holds the two together, because the server build cannot import a script.
 */
export const DEV_PROJECT_REF = 'wtzdzjvvefbcgxdfxqom'

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const missing = SPEC.filter((s) => s.required && !source[s.name]?.trim())

  if (missing.length > 0) {
    const lines = missing.map((s) => `  ${s.name} — ${s.why}`).join('\n')
    throw new Error(
      `Refusing to start: ${missing.length} required environment variable(s) missing.\n\n${lines}\n\n` +
        'Locally: copy apps/server/.env.example to apps/server/.env and fill it from the dev\n' +
        'Supabase project (Settings -> API). Never commit it.\n\n' +
        'On Railway: if this appeared after a rollback, the deployment snapshot predates the\n' +
        'variable. The Variables tab will still list it — the running process does not have it.\n' +
        'Redeploy rather than re-adding it.\n\n' +
        'There is deliberately no local ANTHROPIC_API_KEY and one must not be created; local and\n' +
        'eval runs authenticate through the Claude Code session. See CLAUDE.md.',
    )
  }

  // The dashboard offers several URLs on one page and the REST one is the easy
  // mistake: `https://<ref>.supabase.co/rest/v1/` looks right and routes every
  // auth call into PostgREST, which answers `PGRST125 Invalid path specified in
  // request URL` — an error with no relationship to the cause. Cost a debug cycle
  // on 2026-09-08; rejected here rather than normalised, because silently
  // repairing a wrong value teaches nobody which value was wanted.
  const url = (source['SUPABASE_URL'] as string).replace(/\/+$/, '')
  if (/\/(rest|auth|storage|realtime)\/v\d/.test(url)) {
    throw new Error(
      `SUPABASE_URL is an API endpoint, not the project URL:\n  ${url}\n\n` +
        'Use the bare project URL — https://<ref>.supabase.co — with no path. The client\n' +
        'appends /auth/v1 and /rest/v1 itself. Supabase\'s API settings page shows both;\n' +
        'the one under "Project URL" is the one wanted.',
    )
  }

  // Sample figures overwrite the stored projections, and advice built on them
  // looks entirely normal. So this names the one place they are allowed rather
  // than the places they are not: a database nobody thought of is refused too.
  const showcase = source['SHOWCASE']?.trim() === '1'
  if (showcase && (source['NODE_ENV'] === 'production' || url !== `https://${DEV_PROJECT_REF}.supabase.co`)) {
    throw new Error(
      'Refusing to start: SHOWCASE=1 replaces real projections with sample figures, and is only\n' +
        'allowed on a local server pointed at the dev Supabase project. Unset it.',
    )
  }

  return {
    supabaseUrl: url,
    supabaseAnonKey: source['SUPABASE_ANON_KEY'] as string,
    supabaseServiceKey: source['SUPABASE_SERVICE_KEY'] as string,
    sessionCookieSecret: source['SESSION_COOKIE_SECRET'] as string,
    port: Number(source['PORT'] ?? 8787),
    commit: source['RAILWAY_GIT_COMMIT_SHA'] ?? 'dev',
    isProduction: source['NODE_ENV'] === 'production',
    showcase,
  }
}

/** The full declared surface, so /api/health can report shape without leaking values. */
export const declaredVariables = SPEC.map(({ name, required }) => ({ name, required }))
