# PublishBloom

**Review tomorrow’s posts today.** PublishBloom is an open-source, self-hosted social media scheduler. Give it a product, a few writing rules and a posting time. It drafts captions and artwork up to a day ahead by default, so you can edit or skip a post before it goes live.

[Quick start](#quick-start) · [15-second demo (MP4)](docs/media/demo.mp4) · [Self-hosting guide](docs/self-hosting.md) · [Contribute](CONTRIBUTING.md) · [AGPL v3](LICENSE)

[![Open an Instagram carousel, preview three Italian coast prints, edit the caption and save it back to Schedule](docs/media/demo.gif)](docs/media/demo.mp4)

*The demo uses PublishBloom’s Schedule and editor components with sample artwork and simulated account data. [View the schedule](docs/media/schedule.png) or [inspect the carousel editor](docs/media/carousel.png) at full size.*

## From product to post

Imagine you run a print shop and have 50 copies of each new design.

1. **Set the brief.** Add your prints in **Products**. In **Settings**, tell the writer to mention the edition size and avoid discount language.
2. **Make a draft.** In **Create**, pick a product, choose a single image, story carousel or narrated video, and select a connected account. Manual drafts wait in **Schedule → Needs you**.
3. **Review the details.** Open a post to check each slide, change the caption or ask for a rewrite. Check the approval button before clicking. **Approve & post** publishes immediately.
4. **Repeat on your schedule.** Set a local posting time in **Automations**. Automated posts can go live without approval. Open **Schedule → Upcoming** to make changes before delivery.

## Free tools built in

These run inside the app. They need no API key and no paid plan.

- **Idea calendar.** Create suggests the next holidays and occasions, including Ramadan and both Eids. Tap one to fill in the brief for your product.
- **Post check.** The editor checks length, opening line, hashtags, links and call to action as you type.
- **Calendar export.** Download upcoming posts from Schedule as a file for Google Calendar, Apple Calendar or Outlook.
- **Your best times.** Home shows the hours and days when your own followers click, once there are 20 tracked clicks.

## Where can I publish?

| Platform | Connection options |
| --- | --- |
| Instagram, Facebook | Direct OAuth, Zernio or SocialAPI |
| Pinterest | Direct OAuth or Zernio |
| LinkedIn | Zernio or SocialAPI |
| TikTok | Zernio or SocialAPI, video only |

Available formats also depend on the provider and account. See the [connection guide](docs/self-hosting.md#connecting-accounts) for credentials and callback URLs.

## Quick start

Use Node.js 22 with npm and a PostgreSQL database. The free plans of [Supabase](https://supabase.com) and [Neon](https://neon.com) both work, and so does local Postgres. On Supabase, open **Connect**, copy the **Transaction pooler** address (port 6543) and put your database password in it.

```bash
git clone https://github.com/chentaymane/PublishBloom.git
cd PublishBloom/frontend
npm ci
cp .env.example .env.local
```

In `frontend/.env.local` (copied from the [template](frontend/.env.example)), set `DATABASE_URL` and `AUTH_SECRET`. Generate a fresh secret with the command below. Keep `APP_BASE_URL=http://localhost:3000` for local development.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

After saving the file, run these commands from `frontend/`.

```bash
npm run db:setup
npm run dev
```

Open [localhost:3000](http://localhost:3000) and create an account. Add a text provider key during setup or configure one in the environment. Connect one account before making your first draft.

| To enable | What you need |
| --- | --- |
| AI writing | One key for Groq, OpenRouter, OpenAI, Gemini or Anthropic |
| Scheduled publishing | [A recurring scheduler request](docs/self-hosting.md#running-the-scheduler) with `CRON_SECRET` |
| Narrated videos | [Piper and FFmpeg worker](worker/README.md) on GitHub Actions or a local machine |

### Something not working?

Open `/api/health` on your app. It says whether the database is reachable and what to fix if it is not.

| `reason` | What to do |
| --- | --- |
| `not_configured`, `bad_url` | Set `DATABASE_URL`. Percent-encode special characters in the password (`#` becomes `%23`) |
| `paused_or_missing`, `unknown_host` | Resume the project in Supabase, then copy the pooler address again |
| `bad_password` | Reset the database password and update `DATABASE_URL` |
| `ipv6_only`, `too_many_connections` | Use the Transaction pooler address, port 6543 |
| `missing_schema` | Run `npm run db:setup` |

See [Database on Supabase](docs/self-hosting.md#database-on-supabase) for the details.

PublishBloom runs on Next.js and PostgreSQL. External services may charge for usage. [Read the deployment guide](docs/self-hosting.md) for hosting, artwork storage, API keys and diagnostics.

## Help PublishBloom grow

- **Try it on your own project.** [Report a bug](https://github.com/chentaymane/PublishBloom/issues/new?template=bug.yml) with the platform, format and steps that triggered it.
- **Share a workflow.** Show a draft before and after your edit. Tell other creators which writing rule made the biggest difference. The [sharing kit](docs/share.md) includes the demo and a ready-to-use post.
- **Make a first contribution.** Add a business preset, test a scheduling edge case or improve a confusing setup step. [Start here](CONTRIBUTING.md).

If PublishBloom helps you plan a week of posts, a GitHub star helps others discover it.
