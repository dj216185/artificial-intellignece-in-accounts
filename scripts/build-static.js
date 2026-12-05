/* Builds a single-file app: UI + engine + demo data (no server needed).
   node scripts/build-static.js            -> standalone.html
   node scripts/build-static.js --vercel   -> dist/index.html (also talks to the /api/ai/* functions when they exist) */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const vercel = process.argv.includes('--vercel');
const engine = require('../src/engine.js');

// Wraps the in-browser api() so AI features use the serverless functions, while all data stays in the browser.
const AI_SHIM = `
<script>
(function(){const base=window.api;let AI=false;
const post=(u,b)=>fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
const ready=fetch('/api/ai/status').then(r=>r.ok?r.json():{}).then(j=>{AI=!!j.ai}).catch(()=>{});
window.api=async function(url,opt={}){await ready;const p=new URL(url,'http://x').pathname,m=(opt.method||'GET').toUpperCase();let body={};try{body=JSON.parse(opt.body||'{}')}catch(e){}
  if(p=='/api/state'){const s=await base(url,opt);s.ai=AI;s.llm=AI;return s}
  if(AI&&p=='/api/ai/map'){return post('/api/ai/map',body)}
  if(AI&&p=='/api/ai/review'){return post('/api/ai/review',body)}
  if(AI&&p=='/api/chat'&&m=='POST'){try{const ctx=await base('/api/_context'),r=await post('/api/ai/chat',{message:body.message,ctx});if(r.answer)return{answer:r.answer,mode:'ai'}}catch(e){}return base(url,opt)}
  if(AI&&p=='/api/import/cashbook'&&Array.isArray(body.rows)){try{const need=(await base('/api/_needcat',{method:'POST',body:JSON.stringify({rows:body.rows})})).items;
      if(need.length){const g=(await post('/api/ai/categorize',{items:need})).map||{};let n=0;body.rows.forEach(r=>{if(g[r.particulars]&&need.includes(r.particulars)){r.category=g[r.particulars];n++}});
        const out=await base(url,{...opt,body:JSON.stringify(body)});out.ai_categorized=n;return out}}catch(e){}return base(url,{...opt,body:JSON.stringify(body)})}
  if(p=='/api/ai/review')return{ok:false,reason:'AI not connected'};
  if(p=='/api/ai/map')return{ok:false,reason:'AI is not set up on this deployment (add DEPLOY_API_KEY)'};
  return base(url,opt)}})();
</script>
`;
(async () => {
  await engine.api('/api/demo', { method: 'POST' });
  const s = engine.getState();
  const setsDir = path.join(root, 'sample_data/sets');
  const sets = fs.existsSync(path.join(setsDir, 'sets.json')) ? JSON.parse(fs.readFileSync(path.join(setsDir, 'sets.json'), 'utf8')).map(m => ({ ...m, cashbook: fs.readFileSync(path.join(setsDir, m.id + '_cashbook.csv'), 'utf8'), passbook: fs.readFileSync(path.join(setsDir, m.id + '_passbook.csv'), 'utf8') })) : [];
  const demo = { company: s.company, cb_open: s.cb_open, pb_open: s.pb_open, cashbook: s.cashbook, passbook: s.passbook, seq: s.seq };
  let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const eng = fs.readFileSync(path.join(root, 'src/engine.js'), 'utf8');
  if (!html.includes('async function api(url,opt={}){')) throw new Error('api() not found in index.html');
  html = html.replace('async function api(url,opt={}){', 'async function apiRemote(url,opt={}){');
  const i = html.indexOf('<script>\nconst $=');
  if (i < 0) throw new Error('main script marker not found');
  html = html.slice(0, i) + `<script>window.DEMO=${JSON.stringify(demo)};window.SETS=${JSON.stringify(sets).replace(/</g, '\\u003c')};</script>\n<script>\n${eng}\n</script>\n${vercel ? AI_SHIM : ''}` + html.slice(i);
  const out = vercel ? path.join(root, 'dist', 'index.html') : path.join(root, 'standalone.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log(path.relative(root, out), Math.round(html.length / 1024), 'KB');
})();
