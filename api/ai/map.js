const ai = require('../../src/ai.js');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {};
  if (!ai.enabled()) return res.status(200).json({ ok: false, reason: 'No AI key set on the server (add DEPLOY_API_KEY)' });
  ai.state.lastError = '';
  const map = await ai.mapColumns(b.kind === 'passbook' ? 'passbook' : 'cashbook', Array.isArray(b.rows) ? b.rows.slice(0, 40) : []);
  res.status(200).json({ ok: !!map, map, reason: ai.state.lastError || (map ? '' : 'The AI answered, but not in a usable format') });
};
