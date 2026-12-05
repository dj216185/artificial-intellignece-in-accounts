const ai = require('../../src/ai.js');
module.exports = (req, res) => res.status(200).json({ ai: ai.enabled() });
