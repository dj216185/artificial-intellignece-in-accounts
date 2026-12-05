const ai = require('../../src/ai.js');
module.exports = async (req, res) => {
  const t = await ai.call('Reply with the single word: ready', 'ping', { maxTokens: 10 });
  res.status(200).json({ ok: !!t, enabled: ai.enabled(), provider: ai.providerName(), reply: (t || '').trim(), model: ai.state.model, error: ai.state.lastError });
};
