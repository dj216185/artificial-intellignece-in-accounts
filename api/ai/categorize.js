const ai = require('../../src/ai.js');
const { CATEGORIES } = require('../../src/engine.js');
module.exports = async (req, res) => {
  if (req.method !== 'POST' || !ai.enabled()) return res.status(200).json({ map: {} });
  const items = Array.isArray((req.body || {}).items) ? req.body.items.slice(0, 120).map(x => String(x).slice(0, 120)) : [];
  res.status(200).json({ map: await ai.categorize(items, CATEGORIES) });
};
