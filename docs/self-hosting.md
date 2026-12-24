# Self-hosting PublishBloom

Start with the [local setup](../README.md#quick-start). The Next.js app handles sign-in, account connections, generation and scheduling. Postgres stores user profiles, connections, credentials, queued posts and delivery history. Only narrated videos need a separate worker.

[Supabase](#database-on-supabase) · [Connections](#connecting-accounts) · [Deployment](#deployment) · [Scheduler](#running-the-scheduler) · [Diagnostics](#diagnostics) · [Administration](#administration)

## Configuration

Use the [environment template](../frontend/.env.example) as the reference. For a hosted instance, set the variables in the hosting environment.

- **Database and sessions.** Set `DATABASE_URL`, `AUTH_SECRET` and `APP_BASE_URL`. Use a dedicated, stable `CREDENTIALS_KEY` before storing API keys. It defaults to `AUTH_SECRET`. Changing the effective encryption key makes existing credentials unreadable.
- **Writing.** Configure one or more of `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` and `ANTHROPIC_API_KEY`. Users can add their own keys in Settings. Leave model overrides unset for automatic selection.
- **Artwork.** Product posts can use [the product’s own images](../frontend/lib/designer.js). For generated artwork, set `POSTLY_POLLINATIONS_KEY` from [Pollinations](https://enter.pollinations.ai) if keyless requests fail. Configure `BLOB_READ_WRITE_TOKEN` for Vercel Blob storage. Publishing platforms need to fetch the finished media from a public URL.
- **Public access.** Set `LEGAL_CONTACT_EMAIL` for the Privacy and Terms pages. Keep admin access limited to trusted operators.

## Database on Supabase

1. In your Supabase project, open **Connect** and copy the **Transaction pooler** address. It uses port 6543 and a user named `postgres.<project-ref>`. The direct address (`db.<project-ref>.supabase.co`) is IPv6-only by default, so Vercel cannot reach it.
2. Replace `[YOUR-PASSWORD]`, brackets included. Percent-encode special characters.
3. Set the result as `DATABASE_URL`, both in `frontend/.env.local` and in your hosting environment, then redeploy.
4. Run `npm run db:setup` from `frontend`. **Run it again after every update.** It is safe to repeat.

`db:setup` also turns on row level security for PublishBloom's tables. Supabase otherwise exposes them through its public Data API. The app connects as the tables' owner, so it is not affected.

Connections are encrypted with or without `sslmode=require`. To also verify Supabase's certificate, download it from **Database → Settings** and put its contents in `DATABASE_CA_CERT`.

Supabase pauses free projects that see little activity. Pointing a free uptime monitor at `/api/health` tells you when the database stops answering.

## Connecting accounts

**Aggregator setup.** Add a Zernio or SocialAPI key in the app or set `ZERNIO_API_KEY` or `SOCIALAPI_KEY` for the deployment. Open **Connections**, select a platform and authorize access. The [platform catalog](../frontend/lib/platforms.js) prefers Zernio, then SocialAPI, then direct OAuth when available.

**Direct OAuth.** Register a developer app for each direct integration you use. Register the exact callback URL using your public HTTPS origin in place of `{APP_BASE_URL}`.

| Platform | Client ID and secret | Callback path |
| --- | --- | --- |
| Pinterest | `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET` | `/api/oauth/pinterest/callback` |
| Facebook | `META_CLIENT_ID`, `META_CLIENT_SECRET` | `/api/oauth/facebook/callback` |
| Instagram Login | `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET` | `/api/oauth/instagram/callback` |

For example, register `https://your-host.example/api/oauth/instagram/callback` for Instagram Login. Use a professional Instagram account, a Facebook Page or a Pinterest business account with a board as appropriate. Restart the app after changing environment variables. Developer apps may require platform review before users outside the test group can connect.

## Deployment

1. Create a Postgres database. For Neon, copy the pooled URL. For Supabase, follow [the steps above](#database-on-supabase).
2. Import your fork into Vercel with **frontend** as the root directory, or run `npm run build` and `npm start` from that directory on your server.
3. Set the production environment variables before building. Use the deployed origin for `APP_BASE_URL` and update OAuth callbacks. During a domain change, `PUBLIC_SITE_URL` can direct aggregator callbacks to the new host.
4. Run `npm run db:setup` against the target database before opening the app to users.
5. Configure the scheduler below. For narrated videos, follow the [worker guide](../worker/README.md). The [render workflow](../.github/workflows/render.yml) supports on-demand dispatch and checks the queue every six hours as a fallback. Image and carousel posts work independently.

## Running the scheduler

Set a separate random `CRON_SECRET` on the app. To check authentication without generating or publishing posts, export `APP_BASE_URL` and `CRON_SECRET` in your shell and run this dry run.

```bash
curl --fail --show-error -H "x-cron-secret: $CRON_SECRET" \
  "$APP_BASE_URL/api/cron/autopilot?dry=1"
```

For live publishing, configure a recurring GET or POST to `/api/cron/autopilot` with the same header. On Vercel, append `?wait=0` to let the handler finish in the background. Use a header to keep the secret out of URL logs.

Use the UTC cron expression in **Automations** and refresh it after changing posting times. Alternatively, call the endpoint every few minutes. The app interprets posting times in each automation’s local time zone across daylight saving changes. Check the scheduler status in **Schedule** after the first run.

The [Vercel configuration](../frontend/vercel.json) runs once daily at 06:00 UTC. The [GitHub scheduler workflow](../.github/workflows/scheduler.yml) runs manually with the `POSTLY_URL` variable and `CRON_SECRET` secret. Configure an external scheduler for more frequent delivery.

### What happens on each run

The [scheduler](../frontend/lib/scheduler.js) processes pending work in this order.

1. **Sweeps** slot claims abandoned by a run that was killed mid-generation
2. **Expires** held posts whose minute passed longer ago than the automation's
   catch-up window, so a scheduler that was down for a day does not dump the backlog
3. **Delivers** posts that are due — first, so writing tomorrow never delays today
4. **Retries** transient failures on a growing backoff (~2m, 8m, 25m, 1h, 3h)
5. **Writes** the posts for every slot in the next 24 hours that has none yet
6. **Reconciles** what the platforms actually did with what we assumed

Set `POSTLY_PLAN_AHEAD_HOURS` to change the default 24-hour window. In **Schedule**, edit a prepared post, switch products, skip a slot or post early. Slots outside the window can be skipped or written early.

Slot keys and status transitions help prevent duplicate work. Automation posts stay editable until delivery. A manually scheduled draft handed to an aggregator may need to be cancelled and recreated to change it.

## Making it your own

Nothing in the prompts is tied to a particular business. Everything that shapes
the writing comes from the user's own profile.

| Where | What it controls |
|-------|------------------|
| **Settings → Business type** | A preset that fills the empty fields — printables, e-commerce, services, SaaS, food, creator, local |
| **Settings → Your own rules** | Instructions applied to *every* post, e.g. "never mention discounts", "always say instant download" |
| **Settings → Language** | Captions, hashtags and titles are written in it |
| **Settings → Words to never use** | A hard ban list |
| **Automations → Extra rules** | Added *on top of* the brand rules for one stream only |

Each automation adds its own instructions to the account’s brand rules. To add a business preset, edit [niches.js](../frontend/lib/niches.js) and put trade-specific writing instructions in `custom_prompt`.

## Administration

Set `ADMIN_EMAILS` to a comma-separated list of operator addresses. When it is empty, nobody has access. The `/admin` page shows signups, publishing activity and failing automations. The page and its endpoints check access independently and return 404 to other users.

Deleting a user from there is irreversible and cascades to their connections,
keys, automations, posts and click history. You cannot delete yourself, and you
cannot delete another admin without removing them from `ADMIN_EMAILS` first.

## Diagnostics

For a read-only health audit, run `npm run diagnose` from `frontend`. It checks
the configured app, database heartbeat, queue, confirmed deliveries and possible
timezone mismatches without generating or publishing anything. Missing local
environment variables do not describe the deployed environment.

To check an Instagram delivery directly with the configured publishing provider,
run `node scripts/check-delivery.mjs instagram`. It prints the account identity
and the three most recent delivery results, without tokens. A provider confirmation
does not prove a public post remains available. Open the returned permalink too.

Pinterest links go directly to the store with UTM tags. Measure those clicks in store analytics. Known link-preview bots are excluded from new click
records. Historical counts are unchanged.

## Repository layout

```
.
├── frontend/                 # the app (UI + API + generation pipeline)
│   ├── app/                  # pages and API routes
│   ├── lib/pipeline.js       # copy + artwork generation, publishers, logging
│   ├── lib/platforms.js      # platform registry (OAuth + display metadata)
│   ├── lib/schema.sql        # database schema
│   └── scripts/db-setup.mjs  # applies the schema
└── worker/                   # video renderer (Piper + FFmpeg)
    ├── render_worker.py      # polls the app for jobs
    ├── renderer.py           # voice, Ken Burns, crossfades, captions
    └── hosting.py            # puts the MP4 somewhere platforms can fetch it
```
