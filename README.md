# BRS Agent (Node + pnpm)

Bank Reconciliation Statement agent + finance analytics demo. One Node server serves the web UI and the API.
No database, no login: everything lives in memory and resets when you stop the server.

## Run
```
pnpm install      # no packages to download, this just sets up pnpm
pnpm start        # http://localhost:3000   (PORT=4000 pnpm start to change the port)
```
On a Mac you can also double-click `run.command`. Needs Node 20.12+ (`node -v`).

Other scripts: `pnpm dev` (auto-restart on edits), `pnpm test`, `pnpm build:static` (rebuilds the single-file `standalone.html`).

## Share or host it
- `./run.command` asks how to run: **1** this computer only, **2** Wi-Fi (other devices open `http://<your-ip>:3000`), **3** a temporary public https link (uses `cloudflared` if installed, else localtunnel; the link works while the window stays open).
- Permanent hosting: the repo has a `Dockerfile`. On Render / Railway / Fly.io create a web service from the repo, add `DEPLOY_API_KEY` as an environment variable (never commit `.env`), and it listens on the `PORT` the platform gives it.
- Note: the data is in memory and shared by everyone who opens the link, and a public link spends your AI credits. Fine for a demo, so leave the key out of `.env` on a public host if you do not want that.

## Deploy on Vercel
Vercel runs the app as a static site plus small serverless functions. All data stays in each visitor's browser (so there is no shared state problem), and only the AI calls go through the functions, which keep your key private.
1. Put the folder on GitHub (`.env` is git-ignored), then on vercel.com choose **Add New > Project**, import the repo and press **Deploy**. Nothing else to configure: `vercel.json` sets the build.
   Or from this folder: `pnpm dlx vercel --prod`.
2. For AI, open Project > Settings > Environment Variables, add `DEPLOY_API_KEY` (optional: `DEPLOY_MODEL`), then redeploy.
3. Check it: open `https://<your-app>.vercel.app/api/ai/test`.
Without the key the deployed app still works fully with the built-in recognition. A public link spends your AI credits when visitors use the AI features.

## AI (optional)
Uses the Deploy API (https://docs.deploy.com), model `deepseek-ai/deepseek-v4.1-flash-1017` by default (or `zai-org/glm-5.3-flash`). DeepInfra also works as a fallback.
1. `cp .env.example .env` and set `DEPLOY_API_KEY=your_key` (no quotes). Restart.
2. Check it: open http://localhost:3000/api/ai/test, it should show `"ok": true`.
3. The AI then:
   - maps the columns of uploaded CSVs (you still review them in the preview),
   - categorises cash book rows the rules cannot place,
   - answers the chat assistant.
Without a key everything still works with built-in recognition. If the test shows HTTP 405, the Deploy account is out of balance.

## Layout
```
server.js            HTTP server + AI routes
src/engine.js        matching engine, metrics, projection, demo data (shared with standalone.html)
src/ai.js            AI calls (Deploy / DeepInfra)
public/index.html    the UI
sample_data/         CSVs to try the upload with
test/                pnpm test
```
Ground truth (passbook or cash book) is chosen in the guided setup or Settings. Open the Lab tab to generate your own demo data and experiment.
