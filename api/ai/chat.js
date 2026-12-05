const ai = require('../../src/ai.js');
module.exports = async (req, res) => {
  const b = req.body || {};
  const q = String(b.message || '').trim().slice(0, 500);
  if (req.method !== 'POST' || !q || !ai.enabled() || JSON.stringify(b.ctx || '').length > 60000) return res.status(200).json({ answer: null });
  res.status(200).json({ answer: await ai.chat(q, b.ctx) });
};
