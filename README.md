# 4L Username Checker

Website + Discord bot on one Node backend. Checks 4-character usernames on Discord, Roblox and Minecraft.

## How each platform is checked

| Platform | Method | Result |
|---|---|---|
| Roblox | Official signup validation endpoint | Available / Taken (filtered names → Unknown) |
| Minecraft | Official `minecraftservices.com` profile lookup | 200 = Taken, 404 = Available |
| Discord | **No public API exists** | Unknown by default |

Discord: set `DISCORD_CHECK_MODE=unofficial` to try Discord's undocumented signup endpoint. It can be blocked, captcha-gated or changed at any time. Any response that isn't a clear yes/no is reported as Unknown. Nothing is ever guessed.

Minecraft note: "Available" means no one owns the name right now. Names released recently can sit in a hold period.

## Setup

```bash
npm install
cp .env.example .env      # edit values
npm start                 # website + API on http://localhost:3000
```

Requires Node 18.17+.

## Discord bot

1. Create an app at https://discord.com/developers/applications → **Bot** → copy the token.
2. Put `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` in `.env`.
3. Invite with scopes `bot` + `applications.commands` (no special permissions or intents needed).
4. Run either:
   - `RUN_BOT=true` in `.env`, then `npm start` (one process, simplest), or
   - `npm start` and, in another terminal, `npm run bot` (set `API_BASE_URL` to your backend URL).

Set `DISCORD_GUILD_ID` for instant command registration in one server. Global registration takes up to an hour.

Commands: `/check username`, `/generate [count] [type]`, `/masscheck usernames` (max 20), `/help`.

## API

- `GET /api/check/:username`
- `POST /api/mass` with `{"usernames": ["abcd", "wxyz"]}`
- `GET /api/generate?count=10&charset=letters|numbers|both`
- `GET /api/health`

## Rate limits and caching

- Public API: `RATE_LIMIT_PER_MIN` per IP (default 120). The bot bypasses it with a matching `BOT_API_KEY`.
- Upstream calls are queued per platform with minimum gaps, and a platform that returns 429 is paused and reported as Unknown.
- Results are cached for `CACHE_TTL_SECONDS` (30 s when any platform was Unknown).
- Bot: 3 s cooldown per user.

## Deploy

- **Render / Railway / Fly**: connect the repo, build `npm install`, start `npm start`. Add the env vars, set `TRUST_PROXY=1`, and use `RUN_BOT=true` with `API_BASE_URL` pointing at your public URL (or `http://localhost:$PORT`).
- **Docker**: `docker build -t 4l . && docker run -p 3000:3000 --env-file .env 4l`

## Layout

```
src/checker.js   platform checks, queues, cache, generator
src/server.js    Express API + static site
bot/bot.js       Discord bot (calls the API)
public/index.html  website
```
