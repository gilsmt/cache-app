# Cache App

<a href="https://www.cachd.app" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/badge/Cache-cachd.app-3B3B3B?labelColor=1A1A1A" alt="cachd.app"></a>
<a href="https://docs.cachd.app" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/badge/Docs-Read-E6E6E6?labelColor=C3C3C3&color=E6E6E6" alt="Documentation"></a>
<a href="https://github.com/gilsmt/cache-app/releases" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/github/v/release/gilsmt/cache-app" alt="Release"></a>

Collect, organize, and rediscover everything you've saved across platforms.

> Cache v1.0.0 is now in release candidate testing. The full release is coming soon.

## Why

Bookmarking is broken. When you hit "save" on a tweet, a video, or a post, you are making a deliberate decision that _this is worth remembering_. But that intent is immediately lost. It vanishes into a list you never revisit, scattered across a dozen platforms with no connection to your actual workflow or goals.

The feeds are designed to keep you scrolling, not to help you resurface what you need, when you need it. Existing tools treat the "save" action as an afterthought, a dead end rather than a starting point.

Cache exists because that signal is too valuable to waste. It treats the act of saving as a first-class event and builds the entire experience around turning that intent into action. It does not replace your platforms; it respects the intent behind why you use them and gives it a destination.

<a href="https://deepwiki.com/gilsmt/cache-app" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/badge/Ask-DeepWiki-E6E6E6?labelColor=C3C3C3&color=E6E6E6" alt="Ask DeepWiki"></a>

## What the [Cache App](https://www.cachd.app) does for you

- Integrate Cache into your day-to-day by bringing bookmarks from browsers, Instagram, TikTok, YouTube, X, GitHub, Pinterest, and more into one place. Unlike other tools that cap saves, Cache has no limit.
- Smart Collections uses AI to rank saved items by relevance and adapt to your preferences over time.
- See a 1-line summary for each collection that updates as you add items, then expand it for more detail.
- Get an instant overview of your library metrics.
- Simply ask the Cache AI agent and search across all your saved content.
- Create custom automations for daily digests, summaries, weekly reminders, and more.
- Write notes alongside your bookmarks.
- Share a live view of any collection with anyone, even if they do not use Cache.
- Capture and sync saved content from anywhere on the web with the browser extension.
- Send your saved content to other tools you already use.
- Designed to be simple, low maintenance, and portable.

## Quickstart

### Cloud-hosted: [cachd.app](https://www.cachd.app)

<a href="https://www.cachd.app" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/badge/Open-cachd.app-3B3B3B?labelColor=1A1A1A" alt="Open cachd.app"></a>

### Self-hosted:

<details>
<summary>Self-hosting setup</summary>

You can self-host the Cache App for total control over your data and design. Cache has zero telemetry by default.

The Vercel button is for installations without Stripe. Enter `true` for `SELF_HOSTED` only if **every signed-in user should have full access**. For subscription billing, import the project manually and configure Stripe instead. Set up [Google sign-in](#google-sign-in) before deploying.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgilsmt%2Fcache-app&env=DATABASE_URL,DIRECT_DATABASE_URL,BETTER_AUTH_SECRET,GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,SELF_HOSTED,OPENAI_COMPATIBLE_BASE_URL,OPENAI_COMPATIBLE_API_KEY)

### Prerequisites

- [Bun](https://bun.com/) (version pinned in `package.json`)
- [Node.js 26.x](https://nodejs.org/) (see `.nvmrc`)
- PostgreSQL 12+ (local or remote)
- An [AI provider configuration](#ai-provider)
- [Docker](https://www.docker.com/) (optional)

### Google sign-in

Set `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the server’s runtime environment. The build does not require these credentials. Register `<app-origin>/api/auth/callback/google` as an authorized redirect URI in Google Cloud. Set `BETTER_AUTH_URL` to your public origin if it differs from the Vercel deployment URL. For local development, use `http://localhost:3000`.

### AI provider

For the default model, set `OPENAI_COMPATIBLE_BASE_URL` and `OPENAI_COMPATIBLE_API_KEY` as shown in [the environment example](.env.example).

To use an [AI Gateway Virtual Model](https://vercel.com/docs/ai-gateway/models-and-providers/virtual-models), set `CACHE_AI_MODEL=vmc/<slug>` alongside `AI_GATEWAY_API_KEY`. Cache uses it for text generation and automation workflows. Once configured, you can change the model behind the slug in Vercel without changing Cache's configuration or redeploying the app.

### Local Development

```bash
# Clone the repository
git clone https://github.com/gilsmt/cache-app.git
cd cache-app

# Set up the environment
cp .env.example .env
# Set DATABASE_URL, DIRECT_DATABASE_URL, Google sign-in and AI variables.
# For local development without Stripe, set SELF_HOSTED=true.

# Install dependencies
bun install

# Set up the database
bun run db-deploy

# Start the development server
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables

See the [environment variables reference](.env.example) for the full list.

</details>

## Tech Stack

<details>
<summary>Next.js · Bun · PostgreSQL · Prisma ORM · Better Auth · Tailwind — and more</summary>

| Category                     | Technology                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Framework**                | <a href="https://nextjs.org/"><img src="https://cdn.simpleicons.org/nextdotjs/808080" width="14" height="14"/> Next.js</a> (App Router)                                                                                                                                                                                                                                                                                                                                                                               |
| **UI**                       | <a href="https://react.dev/"><img src="https://cdn.simpleicons.org/react" width="14" height="14"/> React</a>, <a href="https://base-ui.com/"><img src="https://cdn.simpleicons.org/baseui/808080" width="14" height="14"/> Base UI</a>, <a href="https://tailwindcss.com/"><img src="https://cdn.simpleicons.org/tailwindcss" width="14" height="14"/> Tailwind CSS</a>                                                                                                                                               |
| **Rich Text**                | [Lexical](https://lexical.dev/), [Words](https://diffs.com/words)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Database**                 | <a href="https://www.postgresql.org/"><img src="https://cdn.simpleicons.org/postgresql" width="14" height="14"/> PostgreSQL</a> with <a href="https://www.prisma.io/"><img src="https://cdn.simpleicons.org/prisma/808080" width="14" height="14"/> Prisma</a> and <a href="https://neon.com"><img src="https://cdn.simpleicons.org/neon" width="14" height="14"/> Neon</a>, <a href="https://redis.io/"><img src="https://cdn.simpleicons.org/redis" width="14" height="14"/> Redis</a>                              |
| **Auth**                     | <a href="https://better-auth.com/"><img src="https://cdn.simpleicons.org/betterauth/808080" width="14" height="14"/> Better Auth</a>                                                                                                                                                                                                                                                                                                                                                                                  |
| **Validation**               | <a href="https://zod.dev/"><img src="https://cdn.simpleicons.org/zod" width="14" height="14"/> Zod</a>, [@t3-oss/env-nextjs](https://env.t3.gg/)                                                                                                                                                                                                                                                                                                                                                                      |
| **AI/LLM**                   | <a href="https://sdk.vercel.ai/"><img src="https://cdn.simpleicons.org/vercel/808080" width="14" height="14"/> AI SDK</a>, <a href="https://vercel.com/ai-gateway"><img src="https://cdn.simpleicons.org/vercel/808080" width="14" height="14"/> AI Gateway</a>, <a href="https://ai.google.dev/"><img src="https://cdn.simpleicons.org/googlegemini" width="14" height="14"/> Gemini</a>, <a href="https://openrouter.ai/"><img src="https://cdn.simpleicons.org/openrouter" width="14" height="14"/> OpenRouter</a> |
| **Agentic Web Search**       | [Tavily](https://tavily.com/)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Data Fetching**            | <a href="https://swr.vercel.app/"><img src="https://cdn.simpleicons.org/swr/808080" width="14" height="14"/> SWR</a>, [nuqs](https://nuqs.vercel.app/)                                                                                                                                                                                                                                                                                                                                                                |
| **i18n**                     | [gt-next](https://generaltranslation.com)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Subscriptions**            | <a href="https://stripe.com/"><img src="https://cdn.simpleicons.org/stripe" width="14" height="14"/> Stripe</a>                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Durable Execution / Jobs** | <a href="https://workflow-sdk.dev/"><img src="https://cdn.simpleicons.org/vercel/808080" width="14" height="14"/> Workflow SDK</a>                                                                                                                                                                                                                                                                                                                                                                                    |
| **Security**                 | [Arcjet](https://arcjet.com/) (WAF, rate limiting, PII redaction)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Date Handling**            | [Day.js](https://day.js.org/), [chrono-node](https://github.com/wanasit/chrono)                                                                                                                                                                                                                                                                                                                                                                                                                                       |

</details>

## Cache App MCP

Cache App exposes an [MCP](https://modelcontextprotocol.io/) server so AI agents can read and write your library directly. Search bookmarks, save new items, list collections, and more.

Endpoint: `https://www.cachd.app/mcp`

- [llms.txt](https://www.cachd.app/llms.txt) — agent context and tool reference
- Generate a setup prompt with your Bearer token from the app (Integrations → MCP)

## Contributing

Please see the [Contributing Guide](CONTRIBUTING.md) for details.

Open an [issue](https://github.com/gilsmt/cache-app/issues?q=sort%3Aupdated-desc+is%3Aissue+state%3Aopen+) if you believe you've encountered a bug.

## License

Licensed under the Apache License 2.0 - see the [LICENSE file](LICENSE) for details.
