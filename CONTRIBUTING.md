# Contributing to PublishBloom

A useful first contribution can be as small as one sentence. Follow the [quick start](README.md#quick-start) on a fresh machine and send a correction for the first step that made you guess.

## Pick a task

| Interest | A concrete starting point |
| --- | --- |
| Writing | Add a [business preset](frontend/lib/niches.js) for a trade you know. Include a specific audience, one detail to mention and a phrase to avoid. |
| Design | Check the [post editor](frontend/components/PostEditor.jsx) at phone width with a long caption. Include the viewport size and a redacted screenshot in your report. |
| Scheduling | Add a test to [the regression suite](frontend/scripts/regression.test.mjs) for a posting time near midnight in a fractional-offset time zone. |
| Debugging | [Report a reproducible bug](https://github.com/chentaymane/PublishBloom/issues/new?template=bug.yml) or confirm an [existing report](https://github.com/chentaymane/PublishBloom/issues). |

For larger changes, open an issue to describe the problem and the workflow you want to support.

## Check your changes

Fork the repository and create a branch for one change. From your clone, run the offline suite with Node.js 22.

```bash
cd frontend
npm ci
npm test
```

The tests use local fixtures. You can run them without a database, publishing account or AI key. To run the app, follow the [setup guide](README.md#quick-start). Use a test account when checking delivery. **Approve & post** can publish immediately.

- For app changes, run `npm run build` from `frontend/` before opening a pull request. The build downloads Inter from Google Fonts.
- For database changes, keep [schema.sql](frontend/lib/schema.sql) safe to apply repeatedly. Run `npm run db:setup` twice against a development database.
- For worker changes, follow the [local rendering instructions](worker/README.md).
- For documentation, check the rendered Markdown, relative links and image descriptions.

Describe the problem, what changed and how you verified it. Include before-and-after screenshots for visual changes. Keep credentials, private posts and personal account details out of commits, screenshots and logs.
