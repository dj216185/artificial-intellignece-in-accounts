const ai = require('../../src/ai.js');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!ai.enabled()) return res.status(200).json({ ok: false, reason: 'AI not connected' });
  ai.state.lastError = '';
  const r = await ai.reviewBooks((req.body || {}).summary || {});
  res.status(200).json(r ? { ok: true, ...r } : { ok: false, reason: ai.state.lastError || 'No usable answer' });
};
