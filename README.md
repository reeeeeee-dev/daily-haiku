# daily-haiku

Cloudflare Worker that fires every day at **7am America/Chicago** and asks
Claude Haiku for one short haiku via your Claude Code OAuth session.

- **Model:** `claude-haiku-4-5`
- **Auth:** unofficial Claude Code OAuth flow (refresh token rotation in KV)
- **Output:** structured JSON `console.log` — view with `wrangler tail` or in
  the Cloudflare dashboard logs
- **Schedule:** cron fires at 12:00 and 13:00 UTC; the handler runs only when
  it's actually 7am in Chicago, so DST is handled automatically with zero
  manual changes

## One-time setup

### 1. Install deps

```sh
nvm use
corepack enable
yarn install
```

### 2. Capture a Claude Code OAuth refresh token

You need a `refresh_token` from a logged-in Claude Code session. The easiest
way:

```sh
# Make sure you're logged in via Claude Code at least once on this machine.
claude auth status

# Refresh tokens live in the Claude Code config file under the
# "oauth:tokenCache" key. Path differs per OS:
#   macOS:  ~/Library/Application Support/Claude/config.json
#   Linux:  ~/.config/claude/config.json
#
# Example (extract the refreshToken value):
#   jq -r '."oauth:tokenCache".refreshToken' \
#     ~/Library/Application\ Support/Claude/config.json
```

> ⚠️ Refresh tokens are **single-use**. Every cron run rotates the token and
> persists the new one in KV. If you log in again on another device, the
> worker's stored token will be revoked and you'll need to reseed.

### 3. Create the KV namespace

```sh
npx wrangler kv namespace create OAUTH_KV
```

Paste the returned `id` into `wrangler.toml` under `[[kv_namespaces]]`.

### 4. Store the initial refresh token as a secret

```sh
npx wrangler secret put CLAUDE_REFRESH_TOKEN
# paste the refresh_token value, then enter
```

The secret is the *seed* — once the first cron (or manual `/run`) succeeds,
the rotated token lives in KV and the secret is no longer consulted.

### 5. Deploy

```sh
yarn deploy
```

### 6. (Optional) Wire GitHub Actions auto-deploy

Add two repo secrets on GitHub:

- `CLOUDFLARE_API_TOKEN` — create at <https://dash.cloudflare.com/profile/api-tokens>
  with the **Edit Cloudflare Workers** template
- `CLOUDFLARE_ACCOUNT_ID` — find on the Workers dashboard right sidebar

Every push to `main` will typecheck and `wrangler deploy`.

## Manual trigger

```sh
# locally, simulates the cron
yarn trigger
curl http://localhost:8787/__scheduled

# against deployed worker
curl -X POST https://daily-haiku.<your-subdomain>.workers.dev/run
```

## Watching output

```sh
yarn tail
```

Each successful run emits one JSON line:

```json
{"event":"daily_haiku","model":"claude-haiku-4-5","input_tokens":23,"output_tokens":31,"stop_reason":"end_turn","text":"..."}
```

## Editing the prompt

The single prompt lives at the top of [`src/index.ts`](src/index.ts) as
`DAILY_PROMPT`. Change it, `yarn deploy`, done.

## How the schedule works

Cloudflare cron triggers only understand UTC, so we register **two** fires per
day: `0 12,13 * * *`. The handler computes the current Chicago hour via
`Intl.DateTimeFormat` and bails out unless it equals `7`. Result: exactly one
real run per day, correct on both sides of every DST transition, no manual
intervention needed.

## Disclaimer

The OAuth flow used here is **unofficial** — it's the same flow the Claude
Code CLI uses internally, reverse-engineered from community implementations
(see commit history for citations). Anthropic may change it at any time. For
production workloads use `ANTHROPIC_API_KEY` instead.
