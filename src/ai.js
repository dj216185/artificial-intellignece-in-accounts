/* AI helpers (Deploy / DeepInfra, OpenAI-compatible): column mapping for CSV uploads, cash-book categorising, chat. */
/* AI provider: Deploy (DEPLOY_API_KEY) is preferred, DeepInfra (DEEPINFRA_API_KEY) is the fallback. Both speak the OpenAI chat format. */
const state = { lastError: '', model: '', provider: '' };

function provider() {
  if (process.env.DEPLOY_API_KEY) {
    return {
      name: 'Deploy', key: process.env.DEPLOY_API_KEY,
      url: process.env.DEPLOY_URL || 'https://api.deploy.com/api/v1/chat/completions',
      models: [process.env.DEPLOY_MODEL, 'deepseek-ai/deepseek-v4.1-flash-1017', 'zai-org/glm-5.3-flash'],
      stop: [401, 405, 429], // bad key, out of balance, rate limit: another model will not help
      extra: m => ({ reasoning_effort: /deepseek/.test(m) ? 'none' : 'low' }), // keep answers fast and the content clean
      headroom: 1500,
    };
  }
  if (process.env.DEEPINFRA_API_KEY) {
    return {
      name: 'DeepInfra', key: process.env.DEEPINFRA_API_KEY,
      url: process.env.DEEPINFRA_URL || 'https://api.deepinfra.com/v1/openai/chat/completions',
      models: [process.env.DEEPINFRA_MODEL, 'meta-llama/Llama-3.3-70B-Instruct-Turbo', 'meta-llama/Meta-Llama-3.1-70B-Instruct', 'Qwen/Qwen2.5-72B-Instruct'],
      stop: [401, 402, 403, 429], extra: () => ({}), headroom: 0,
    };
  }
  return null;
}

const enabled = () => !!provider();
const providerName = () => (provider() || {}).name || '';

async function call(system, user, { json = false, maxTokens = 900, timeout = 40000 } = {}) {
  const P = provider();
  if (!P) { state.lastError = 'No AI key found. Set DEPLOY_API_KEY (or DEEPINFRA_API_KEY) in .env or the host environment, then restart.'; return null; }
  state.provider = P.name;
  for (const model of [...new Set(P.models.filter(Boolean))]) {
    const variants = json ? [{ json: true, extra: true }, { extra: true }, {}] : [{ extra: true }, {}];
    for (const v of variants) {
      const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0, max_tokens: maxTokens + P.headroom };
      if (v.extra) Object.assign(body, P.extra(model));
      if (v.json) body.response_format = { type: 'json_object' };
      try {
        const res = await fetch(P.url, {
          method: 'POST', headers: { Authorization: `Bearer ${P.key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
        });
        if (!res.ok) {
          state.lastError = `${P.name} HTTP ${res.status} on ${model}: ${(await res.text()).slice(0, 200)}`;
          console.log(state.lastError);
          if (P.stop.includes(res.status)) return null;
          continue; // 400 etc: retry without the optional parameters, then try the next model
        }
        const data = await res.json();
        let text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (typeof text !== 'string' || !text.trim()) { state.lastError = `${P.name} returned an empty answer on ${model}`; continue; }
        text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        state.lastError = ''; state.model = model;
        return text;
      } catch (e) {
        state.lastError = `Could not reach ${P.name}: ${e.message}`;
        console.log(state.lastError);
        return null;
      }
    }
  }
  return null;
}

async function callJson(system, user, opts) {
  let t = await call(system, user, { ...opts, json: true });
  if (!t) return null;
  t = t.trim().replace(/^```(?:json)?|```$/gm, '').trim();
  try { return JSON.parse(t); } catch { const m = t.match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } }
}

const MAP_SYSTEM = `You read messy bank / cash-book CSV files for an Indian bookkeeping tool and decide what each column means.
You get the first lines of the file as a JSON array of rows (row index = position in the array, columns by index, starting at 0).
Reply with ONE JSON object and nothing else:
{"header_row": int or -1, "first_data_row": int,
 "date": col, "text": col (narration / particulars), "ref": col (cheque / UTR / reference no.) or -1, "category": col or -1,
 "layout": "split" | "typed" | "signed" | "suffix",
 "in_col": col or -1, "out_col": col or -1,   (layout split: the column holding money IN and the column holding money OUT)
 "amount": col or -1, "type": col or -1,      (layout typed: one amount column + a Dr/Cr/type column; layout signed: one amount, negative = out; suffix: amount text ends with Dr/Cr)
 "balance": col or -1, "day_first": true/false,
 "looks_like": "cashbook" or "passbook", "notes": [up to 4 short plain-English sentences explaining your decisions]}
Rules: money IN means receipts for a cash book and deposits/credits for a bank passbook. In a bank statement Withdrawal/Debit is money OUT and Deposit/Credit is money IN. In a cash book Debit is money IN and Credit is money OUT.
Use the running-balance column, when there is one, to check which side is in and which is out. Ignore bank-details lines above the table and total / summary rows. Never invent column indexes that do not exist.`;

async function mapColumns(kind, rowsIn) {
  const rows = (rowsIn || []).slice(0, 40).map(r => r.map(c => String(c).slice(0, 60)));
  const out = await callJson(MAP_SYSTEM, `The user uploaded this as their ${kind === 'cashbook' ? 'cash book' : 'bank passbook'}.\nROWS:\n${JSON.stringify(rows)}`);
  if (!out || typeof out !== 'object') return null;
  const ncol = Math.max(0, ...rows.map(r => r.length));
  const col = k => { const v = out[k]; return Number.isInteger(v) && v >= -1 && v < ncol ? v : -1; };
  const res = {};
  for (const k of ['date', 'text', 'ref', 'category', 'in_col', 'out_col', 'amount', 'type', 'balance']) res[k] = col(k);
  res.header_row = Number.isInteger(out.header_row) && out.header_row >= -1 && out.header_row < rows.length ? out.header_row : -1;
  res.first_data_row = Number.isInteger(out.first_data_row) && out.first_data_row >= 0 && out.first_data_row < rows.length ? out.first_data_row : null;
  res.layout = ['split', 'typed', 'signed', 'suffix'].includes(out.layout) ? out.layout : null;
  res.day_first = out.day_first !== false;
  res.looks_like = ['cashbook', 'passbook'].includes(out.looks_like) ? out.looks_like : null;
  res.notes = Array.isArray(out.notes) ? out.notes.slice(0, 4).map(n => String(n).slice(0, 200)) : [];
  if (res.date < 0 || res.first_data_row === null) return null;
  return res;
}

async function categorize(items, categories) {
  const uniq = [...new Set(items.filter(Boolean))].slice(0, 120);
  if (!uniq.length) return {};
  const out = await callJson(
    `You classify cash-book narrations of a small Indian business into one category each. Allowed categories: ${categories.join(', ')}. ` +
    `Reply with ONE JSON object {"<narration>": "<category>", ...} using exactly the narrations given as keys. If unsure use 'Miscellaneous' if allowed, else 'Other Income' for money received.`,
    JSON.stringify(uniq), { maxTokens: 2500, timeout: 45000 });
  if (!out || typeof out !== 'object') return {};
  const ok = Object.fromEntries(categories.map(c => [c.toLowerCase(), c]));
  const res = {};
  for (const [k, v] of Object.entries(out)) if (uniq.includes(k) && ok[String(v).toLowerCase()]) res[k] = ok[String(v).toLowerCase()];
  return res;
}

async function chat(q, ctx) {
  if (!ctx || !enabled()) return null;
  return call('You are a concise finance and accounting assistant for a small business, inside a bank-reconciliation tool. Answer ONLY from the JSON data given. ' +
    'Amounts are Indian rupees; use Indian number grouping. Be brief (under 150 words), use short bullets when helpful, and say so if the data cannot answer. Profit here is cash-basis, from the cash book.',
    `DATA:\n${JSON.stringify(ctx)}\n\nQUESTION: ${q}`, { maxTokens: 600 });
}

const REVIEW_SYSTEM = `You are a careful Indian accountant checking two books BEFORE a bank reconciliation is prepared.
You get a JSON summary of what a program read from the cash book (bank column) and the bank pass book: business names found in the files, layout, number of entries, opening and closing balances, whether the entries add up to the closing balance, date range, cheque numbers, totals and a sample of entries.
Think step by step about whether the program read the books correctly and whether a reconciliation makes sense. Check: are both books for the same business and period? do the entries add up? are receipts and payments (deposits and withdrawals) on the right side? does anything look like a question paper or answer sheet instead of a book? is the opening balance sensible (an overdraft is a negative balance)?
Reply ONLY with JSON: {"verdict":"ok"|"warn"|"stop","thoughts":["short sentence", ...max 5],"issues":["short sentence", ...]}.
Use "stop" only when a reconciliation would be meaningless (for example two different businesses). Use simple English a school student understands.`;

async function reviewBooks(summary) {
  const j = await callJson(REVIEW_SYSTEM, JSON.stringify(summary).slice(0, 12000), { maxTokens: 600 });
  if (!j || !j.verdict) return null;
  const arr = x => (Array.isArray(x) ? x : []).map(String).filter(Boolean).slice(0, 6);
  return { verdict: ['ok', 'warn', 'stop'].includes(j.verdict) ? j.verdict : 'warn', thoughts: arr(j.thoughts), issues: arr(j.issues) };
}

module.exports = { enabled, providerName, call, mapColumns, categorize, chat, reviewBooks, state };
