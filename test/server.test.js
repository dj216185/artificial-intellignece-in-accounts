const { test, before, after } = require('node:test');
const assert = require('node:assert');
process.env.DEEPINFRA_API_KEY = ''; process.env.DEPLOY_API_KEY = ''; // keep tests offline even if a real key is in .env
const { server } = require('../server.js');
let base;
before(async () => { await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());
const j = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json' }, body: o.body && JSON.stringify(o.body) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };

test('serves the UI', async () => { const r = await fetch(base + '/'); assert.equal(r.status, 200); assert.match(await r.text(), /Artificial Intelligence in Accounting/); });
test('demo loads and reconciles with a tied BRS', async () => {
  await j('/api/reset', { method: 'POST' }); await j('/api/demo', { method: 'POST' });
  const st = (await j('/api/state')).j; assert.equal(st.cashbook.length, 157); assert.equal(st.passbook.length, 165); assert.equal(st.ai, false);
  const r = (await j('/api/reconcile')).j; assert.equal(r.stats.match_rate, 96.2); assert.equal(r.brs.tied, true);
});
test('both ground-truth modes tie out', async () => {
  for (const truth of ['cashbook', 'passbook']) { await j('/api/settings', { method: 'POST', body: { truth } }); assert.equal((await j('/api/reconcile')).j.brs.tied, true); }
});
test('metrics, projection and chat', async () => {
  assert.ok((await j('/api/metrics')).j.totals); assert.equal((await j('/api/projection?months=6')).j.forecast.length, 6);
  const c = (await j('/api/chat', { method: 'POST', body: { message: 'what is my profit?' } })).j; assert.equal(c.mode, 'rules'); assert.ok(c.answer.length > 10);
});
test('CRUD', async () => {
  const c = (await j('/api/cashbook', { method: 'POST', body: { date: '2026-04-02', particulars: 'Test sale', ref: 'X1', type: 'receipt', amount: 100, category: 'Sales' } })).j;
  assert.ok(c.id); assert.equal((await j('/api/cashbook/' + c.id, { method: 'PUT', body: { ...c, amount: 250 } })).j.amount, 250);
  assert.equal((await j('/api/cashbook/' + c.id, { method: 'DELETE' })).s, 200); assert.equal((await j('/api/cashbook/' + c.id, { method: 'DELETE' })).s, 404);
  assert.equal((await j('/api/cashbook', { method: 'POST', body: { date: 'bad' } })).s, 400);
});
test('import + csv downloads + AI routes degrade gracefully', async () => {
  const r = (await j('/api/import/passbook', { method: 'POST', body: { rows: [{ date: '2026-04-01', description: 'NEFT', ref: '', type: 'deposit', amount: 5 }] } })).j; assert.equal(r.imported, 1);
  assert.match(await (await fetch(base + '/sample/cashbook.csv')).text(), /^date,particulars/);
  assert.match(await (await fetch(base + '/demo/passbook.csv')).text(), /^date,description/);
  assert.equal((await j('/api/ai/map', { method: 'POST', body: { kind: 'passbook', rows: [] } })).j.ok, false);
});
