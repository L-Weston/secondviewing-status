# Second Viewing Status Checker

A lightweight Cloudflare Worker that checks public Second Viewing endpoints every 5 minutes and serves a safe, read-only `GET /status.json` feed for `status.secondviewing.com`.

## Setup

1. Create a KV namespace:
   ```bash
   npx wrangler kv namespace create STATUS_KV
   ```
2. Paste the returned `id` into `worker/wrangler.toml`.
3. Update the `url` entries in `worker/src/index.ts` to point to your public `/health` endpoints.
4. Deploy:
   ```bash
   cd worker && npx wrangler deploy
   ```
5. Set `VITE_STATUS_API_URL` in your `secondviewing-status` Cloudflare Pages project to your deployed worker URL + `/status.json` (e.g. `https://secondviewing-status-checker.<your-subdomain>.workers.dev/status.json`).
