/* BRS Agent: one Node server = web UI + API + optional DeepInfra AI. No database, no login; state lives in memory. */
const http = require('http');
const fs = require('fs');
const path = require('path');

try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* .env is optional */ }

const engine = require('./src/engine.js');
const ai = require('./src/ai.js');

const PUBLIC = path.join(__dirname, 'public');
const send = (res, code, body, type = 'application/json', extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const readBody = req => new Promise((resolve, reject) => {
  let n = 0; const chunks = [];
  req.on('data', c => { n += c.length; if (n > 25e6) { reject(new Error('Request too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => { const t = Buffer.concat(chunks).toString('utf8'); try { resolve(t ? JSON.parse(t) : {}); } catch { reject(new Error('Bad JSON')); } });
  req.on('error', reject);
});

// Rows the keyword rules could only file under "Other ..." get a better category from the AI.
async function aiCategorise(rows) {
  if (!ai.enabled()) return 0;
  const need = rows.filter(r => { try { return /^other (expense|income)$/i.test(engine.clean('cashbook', { ...r, category: r.category || '' }).category); } catch { return false; } });
  const got = await ai.categorize(need.map(r => r.particulars), engine.CATEGORIES);
  let n = 0;
  for (const r of need) if (got[r.particulars]) { r.category = got[r.particulars]; n++; }
  return n;
}

async function route(req, res, url) {
  const p = url.pathname, method = req.method;

  if (method === 'GET' && (p === '/' || p === '/index.html')) return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), 'text/html; charset=utf-8');
  let m;
  if (method === 'GET' && (m = p.match(/^\/sample\/(cashbook|passbook)\.csv$/)))
    return send(res, 200, engine.SAMPLE[m[1]], 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename=sample_${m[1]}.csv` });
  if (method === 'GET' && (m = p.match(/^\/demo\/(cashbook|passbook)\.csv$/)))
    return send(res, 200, engine.demoCsv(m[1]), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename=demo_${m[1]}.csv` });

  if (method === 'GET' && p === '/api/sets') {
    const dir = path.join(__dirname, 'sample_data', 'sets');
    let list = [];
    try { list = JSON.parse(fs.readFileSync(path.join(dir, 'sets.json'), 'utf8')).map(s => ({ ...s, cashbook: fs.readFileSync(path.join(dir, s.id + '_cashbook.csv'), 'utf8'), passbook: fs.readFileSync(path.join(dir, s.id + '_passbook.csv'), 'utf8') })); } catch { /* no sample sets */ }
    return send(res, 200, list);
  }
  if (!p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

  // ---- AI routes
  if (p === '/api/ai/test') {
    const t = await ai.call('Reply with the single word: ready', 'ping', { maxTokens: 10 });
    return send(res, 200, { ok: !!t, enabled: ai.enabled(), provider: ai.providerName(), reply: (t || '').trim(), model: ai.state.model, error: ai.state.lastError });
  }
  const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req);
  if (p === '/api/ai/review' && method === 'POST') {
    if (!ai.enabled()) return send(res, 200, { ok: false, reason: 'AI not connected' });
    ai.state.lastError = '';
    const r = await ai.reviewBooks(body.summary || {});
    return send(res, 200, r ? { ok: true, ...r } : { ok: false, reason: ai.state.lastError || 'No usable answer' });
  }
  if (p === '/api/ai/map' && method === 'POST') {
    if (!ai.enabled()) return send(res, 200, { ok: false, reason: 'No AI key found (set DEPLOY_API_KEY in .env and restart)' });
    ai.state.lastError = '';
    const map = await ai.mapColumns(body.kind || 'cashbook', body.rows || []);
    const reason = ai.state.lastError || (map ? '' : 'The AI answered, but not in a usable format');
    console.log('AI map:', map ? 'ok' : 'FAILED - ' + reason);
    return send(res, 200, { ok: !!map, map, reason });
  }

  // ---- routes that need the AI on top of the engine
  let aiCategorised = 0;
  if (p === '/api/chat' && method === 'POST') {
    const q = String(body.message || '').trim().slice(0, 500);
    if (!q) throw new Error('Empty message');
    const a = await ai.chat(q, engine.chatContext());
    if (a) return send(res, 200, { answer: a, mode: 'ai' });
  }
  if (p === '/api/import/cashbook' && method === 'POST' && Array.isArray(body.rows)) aiCategorised = await aiCategorise(body.rows);

  // ---- everything else is handled by the shared engine
  const qs = url.search || '';
  const out = await engine.api(p + qs, { method, body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body) });
  if (p === '/api/state') { out.ai = ai.enabled(); out.llm = ai.enabled(); }
  if (aiCategorised) out.ai_categorized = aiCategorised;
  return send(res, 200, out);
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res, new URL(req.url, 'http://localhost'));
  } catch (e) {
    const code = /^Not found/.test(e.message) ? 404 : 400;
    send(res, code, { error: e.message });
  }
});

function listen(port, tries = 10) {
  server.once('error', e => {
    if (e.code === 'EADDRINUSE' && tries > 0) { console.log(`  Port ${port} is busy, trying ${port + 1}...`); listen(port + 1, tries - 1); } else throw e;
  });
  const host = process.env.HOST || '127.0.0.1';
  server.listen(port, host, () => {
    console.log(`\n  BRS Agent running ->  http://localhost:${port}` + (host === '127.0.0.1' ? '' : `   (listening on ${host}, reachable from other devices)`));
    console.log(ai.enabled() ? `  AI: ${ai.providerName()} key found (test it at /api/ai/test)\n` : '  AI: off (add DEPLOY_API_KEY to .env to switch it on)\n');
  });
}
if (require.main === module) listen(+process.env.PORT || 3000);
module.exports = { server, listen };
