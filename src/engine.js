/* BRS engine (reconcile, metrics, projection, chat rules, demo generator, in-process API router).
   Runs in Node (server.js) and in the browser (standalone.html). */
(function(root){
const FIXED=new Set(['rent','salaries','utilities','insurance','loan interest']);
const NON_PL=new Set(['capital','loan received','loan repayment','drawings','asset purchase']);
const CATEGORIES=['Sales','Service Income','Interest Income','Other Income','Purchases','Rent','Salaries','Utilities','Insurance','Loan Interest','Transport','Marketing','Repairs','Bank Charges','Other Expense','Dishonour','Capital','Loan Received','Loan Repayment','Drawings','Asset Purchase'];
const DIR={receipt:'in',deposit:'in',payment:'out',withdrawal:'out'};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DEF={onboarded:false,truth:'passbook',window_days:15,stale_days:90,level:'beginner',goals:['reconcile','insights','forecast','chat'],business:'Retail / Trading'};
let ST={company:'',cb_open:0,pb_open:0,cashbook:[],passbook:[],seq:0,settings:{...DEF},queried:[]};
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const inr=n=>(Math.round(n)<0?'-':'')+'₹'+Math.abs(Math.round(n)).toLocaleString('en-IN');
const dday=s=>Date.parse(s+'T00:00:00Z')/864e5;
const nid=p=>p+(++ST.seq);
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
const cmp=(a,b)=>a<b?-1:a>b?1:0;

function parseDate(s){
  s=String(s||'').trim();let y,m,d,x;
  if(x=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)){y=+x[1];m=+x[2];d=+x[3]}
  else if(x=s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/)){d=+x[1];m=+x[2];y=+x[3]}
  else throw new Error(`Unrecognised date '${s}' (use YYYY-MM-DD or DD-MM-YYYY)`);
  const t=new Date(Date.UTC(y,m-1,d));
  if(t.getUTCMonth()!=m-1||t.getUTCDate()!=d)throw new Error(`Invalid date '${s}'`);
  return t.toISOString().slice(0,10)}
function parseAmount(s){
  if(typeof s=='number')return s;
  s=String(s??'').replace(/[₹,\s]|rs\.?|inr/gi,'');if(s===''||s=='-')return 0;
  const v=Number(s);if(Number.isNaN(v))throw new Error(`Bad amount '${s}'`);return v}
function clean(kind,d){
  const dt=parseDate(d.date),amt=parseAmount(d.amount);
  if(!(amt>0))throw new Error('Amount must be greater than zero');
  const ref=String(d.ref||'').trim().toUpperCase().slice(0,30),typ=String(d.type||'').trim().toLowerCase();
  if(kind=='cashbook'){
    if(typ!='receipt'&&typ!='payment')throw new Error('Type must be receipt or payment');
    const cat=String(d.category||'').trim()||(typ=='receipt'?'Sales':'Other Expense');
    return{date:dt,particulars:(String(d.particulars||'-').trim().slice(0,90))||'-',ref,type:typ,amount:r2(amt),category:cat.slice(0,30)}}
  if(typ!='deposit'&&typ!='withdrawal')throw new Error('Type must be deposit or withdrawal');
  return{date:dt,description:(String(d.description||'-').trim().slice(0,90))||'-',ref,type:typ,amount:r2(amt)}}
function kindOf(e){const c=e.category.trim().toLowerCase();
  if(c=='dishonour'&&e.type=='payment')return'revenue_minus';
  if(NON_PL.has(c))return'non_pl';if(e.type=='receipt')return'income';return FIXED.has(c)?'fixed':'variable'}
function bank(){
  const cb=ST.cb_open+sum(ST.cashbook,e=>e.type=='receipt'?e.amount:-e.amount);
  const pb=ST.pb_open+sum(ST.passbook,e=>e.type=='deposit'?e.amount:-e.amount);return[r2(cb),r2(pb)]}

/* ---- csv ---- */
function csvRows(text){
  const rows=[];let row=[],f='',q=false;text=text.replace(/^﻿/,'');
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c=='"'){if(text[i+1]=='"'){f+='"';i++}else q=false}else f+=c}
    else if(c=='"')q=true;else if(c==','){row.push(f);f=''}
    else if(c=='\n'||c=='\r'){if(c=='\r'&&text[i+1]=='\n')i++;row.push(f);f='';rows.push(row);row=[]}
    else f+=c}
  if(f!==''||row.length){row.push(f);rows.push(row)}return rows}
function parseCsv(text,kind){
  const all=csvRows(text);if(!all.length)return{rows:[],errors:[]};
  const hdr=all[0].map(h=>h.trim().toLowerCase()),rows=[],errors=[];
  all.slice(1).forEach((cells,i)=>{
    const r={};hdr.forEach((h,j)=>r[h]=(cells[j]||'').trim());
    if(!Object.values(r).some(v=>v))return;
    const ref=r.ref||r['cheque no']||r.cheque_no||r['chq no'];
    try{
      if(kind=='cashbook'){let typ=(r.type||'').toLowerCase(),amt=r.amount||'';
        if(!typ){const rc=parseAmount(r.receipt||r.debit||0),pm=parseAmount(r.payment||r.credit||0);if(rc){typ='receipt';amt=rc}else{typ='payment';amt=pm}}
        rows.push(clean(kind,{date:r.date,particulars:r.particulars||r.narration,ref,type:typ,amount:amt,category:r.category}))}
      else{let typ=(r.type||'').toLowerCase(),amt=r.amount||'';
        if(!typ){const dp=parseAmount(r.deposit||r.credit||0),wd=parseAmount(r.withdrawal||r.debit||0);if(dp){typ='deposit';amt=dp}else{typ='withdrawal';amt=wd}}
        rows.push(clean(kind,{date:r.date,description:r.description||r.particulars||r.narration,ref,type:typ,amount:amt}))}
    }catch(e){errors.push(`Row ${i+2}: ${e.message}`)}});
  return{rows,errors}}

function classifyPb(p){const d=p.description.toLowerCase();
  if(p.type=='withdrawal'){
    if(/charge|fee|sms|gst|amc|penalty/.test(d))return['Bank Charges','Bank charges / fees'];
    if(/return|bounce|dishon|insufficient|unpaid/.test(d))return['Dishonour','Customer cheque dishonoured'];
    if(/ecs|emi|premium|insurance|lic/.test(d))return['Insurance','Standing instruction / premium'];
    return['Other Expense','Direct debit by bank']}
  if(/interest/.test(d))return['Interest Income','Interest credited by bank'];
  if(/neft|rtgs|upi|imps|cr\b|deposit/.test(d))return['Sales','Direct deposit by customer'];
  return['Other Income','Direct credit by bank']}

/* ---- reconciliation ---- */
const WHY={
 mismatch:'The same cheque shows a different amount in each record, so one of them has a typing mistake.',
 duplicate:'This looks like it was written twice in your cash book, but the bank only paid it once.',
 dishonour:"A customer's cheque bounced. The bank took the money back, but your cash book still counts it as received.",
 unrecorded_debit:'The bank deducted something (a fee or auto-payment) that is not in your cash book yet.',
 unrecorded_credit:'The bank added money (interest or a direct deposit) that is not in your cash book yet.',
 pending_payment:'You wrote this cheque but it has not reached the bank yet. This is normal and sorts itself out.',
 stale_payment:'This cheque is old. Banks usually refuse cheques after 3 months, so it may never be paid.',
 pending_receipt:'You deposited this cheque but the bank has not credited it yet. Normal for a few days.',
 stale_receipt:'This deposit is taking unusually long. Check with the bank or the customer.'};
const nref=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^(CHEQUE|CHQ|CHK|NO)+/,'').replace(/^0+/,'');
function reconcile(){
  const S=ST.settings,WIN=+S.window_days,STALE=+S.stale_days,truth=S.truth,queried=new Set(ST.queried);
  const so=(a,b)=>cmp(a.date,b.date)||cmp(a.id,b.id);
  const cb=[...ST.cashbook].sort(so),pb=[...ST.passbook].sort(so);
  const pairs=[],usedC=new Set(),usedP=new Set();
  const link=(c,p,kind)=>{pairs.push({cb:c,pb:p,kind});usedC.add(c.id);usedP.add(p.id)};
  const conflict=(c,p)=>!!(nref(c.ref)&&nref(p.ref)&&nref(c.ref)!=nref(p.ref));
  const byRef=new Map();
  pb.forEach(p=>{if(nref(p.ref)){const k=DIR[p.type]+'|'+nref(p.ref);if(!byRef.has(k))byRef.set(k,[]);byRef.get(k).push(p)}});
  cb.forEach(c=>{if(!nref(c.ref))return;for(const p of byRef.get(DIR[c.type]+'|'+nref(c.ref))||[])
    if(!usedP.has(p.id)&&Math.abs(p.amount-c.amount)<.005){link(c,p,'exact');break}});
  cb.forEach(c=>{if(usedC.has(c.id)||!nref(c.ref))return;for(const p of byRef.get(DIR[c.type]+'|'+nref(c.ref))||[])
    if(!usedP.has(p.id)){link(c,p,'mismatch');break}});
  cb.forEach(c=>{if(usedC.has(c.id))return;let best=null;
    for(const p of pb){if(usedP.has(p.id)||DIR[p.type]!=DIR[c.type]||conflict(c,p)||Math.abs(p.amount-c.amount)>=.005)continue;
      const dd=Math.abs(dday(p.date)-dday(c.date));if(dd<=WIN&&(!best||dd<best[0]))best=[dd,p]}
    if(best)link(c,best[1],'date')});
  const dg=x=>[...String(Math.trunc(x))].sort().join('');
  cb.forEach(c=>{if(usedC.has(c.id))return;
    for(const p of pb){if(usedP.has(p.id)||DIR[p.type]!=DIR[c.type]||conflict(c,p))continue;
      if(dg(c.amount)==dg(p.amount)&&Math.abs(c.amount-p.amount)>.005&&Math.abs(dday(p.date)-dday(c.date))<=WIN){link(c,p,'mismatch');break}}});

  const dates=cb.concat(pb).map(e=>e.date),periodEnd=dates.length?dates.reduce((a,b)=>a>b?a:b):new Date().toISOString().slice(0,10);
  const[cbBal,pbBal]=bank();
  const seen=new Set(),dup=new Set();
  cb.forEach(c=>{const k=JSON.stringify([c.date,c.type,r2(c.amount),c.ref,c.particulars]);if(seen.has(k)&&!usedC.has(c.id))dup.add(c.id);seen.add(k)});
  const pn=t=>String(t||'').toLowerCase().replace(/\(.*?\)|\b(to|by|cheque|chq|ch)\b|[^a-z]/g,'');
  cb.forEach(c=>{if(usedC.has(c.id)||dup.has(c.id)||nref(c.ref)||!pn(c.particulars))return;
    const twin=cb.find(o=>o.id!=c.id&&usedC.has(o.id)&&o.type==c.type&&Math.abs(o.amount-c.amount)<.005&&pn(o.particulars)==pn(c.particulars)&&Math.abs(dday(o.date)-dday(c.date))<=10);
    if(twin)dup.add(c.id)});
  const findings=[];let fid=0;
  const add=(sev,typ,title,detail,amount,action=null,cb_id=null,pb_id=null,why='')=>{
    const q=!!action&&action.kind=='flag_bank'&&queried.has(pb_id||cb_id);
    findings.push({id:'f'+(++fid),severity:sev,type:typ,group:typ.startsWith('pending')&&sev=='low'?'timing':'attention',title,detail,why,amount:r2(amount),action:q?null:action,queried:q,cb_id,pb_id})};
  const cbS={},pbS={};let pendIn=0,pendOut=0,dupIn=0,dupOut=0,unrIn=0,unrOut=0,errNet=0;const nPI=[],nPO=[],nUI=[],nUO=[];
  const trusted=truth=='cashbook'?'cash book':'passbook';
  pairs.forEach(pr=>{const c=pr.cb,p=pr.pb;
    if(pr.kind=='mismatch'){const diff=r2(p.amount-c.amount);errNet+=c.type=='receipt'?diff:-diff;cbS[c.id]=pbS[p.id]='mismatch';
      const act=truth=='passbook'?{kind:'set_cb_amount',cb_id:c.id,amount:p.amount,label:`Correct cash book to ${inr(p.amount)}`}:{kind:'flag_bank',key:p.id,label:`Ask the bank to correct it to ${inr(c.amount)}`};
      add('high','mismatch',`Amount mismatch on ${c.ref||'entry'}`,`Cash book shows ${inr(c.amount)} (${c.particulars}) but bank shows ${inr(p.amount)}. Difference ${inr(Math.abs(diff))} - possible transposition or posting error. Trusted record: ${trusted}.`,Math.abs(diff),act,c.id,p.id,WHY.mismatch)}
    else cbS[c.id]=pbS[p.id]='matched'});
  cb.forEach(c=>{if(usedC.has(c.id))return;const age=Math.round(dday(periodEnd)-dday(c.date));
    if(dup.has(c.id)){cbS[c.id]='duplicate';if(c.type=='payment')dupOut+=c.amount;else dupIn+=c.amount;
      add('high','duplicate',`Possible duplicate entry: ${c.particulars}`,`${c.particulars} for ${inr(c.amount)} is entered twice in the cash book (${c.date} and once more nearby); the bank shows it only once.`,c.amount,{kind:'delete_cb',cb_id:c.id,label:'Delete duplicate entry'},c.id,null,WHY.duplicate);return}
    cbS[c.id]='timing';
    if(c.type=='payment'){pendOut+=c.amount;nPO.push(c);const st=age>STALE;
      add(st?'medium':'low','pending_payment',st?`Stale cheque (older than ${STALE} days)`:'Cheque issued, not yet presented',`${c.particulars} - cheque ${c.ref||'-'} dated ${c.date} (${age} days ago).`+(st?' Bank may refuse it - consider reissuing / reversing.':' Timing difference; no entry needed.'),c.amount,null,c.id,null,st?WHY.stale_payment:WHY.pending_payment)}
    else{pendIn+=c.amount;nPI.push(c);const st=age>15;
      add(st?'medium':'low','pending_receipt',st?'Deposit not credited by bank':'Cheque deposited, not yet cleared',`${c.particulars} - ${c.ref||'no ref'} dated ${c.date} (${age} days ago).`+(st?' Taking long - follow up with bank / customer.':' Timing difference; no entry needed.'),c.amount,null,c.id,null,st?WHY.stale_receipt:WHY.pending_receipt)}});
  const ours=cb.filter(c=>c.type=='payment'&&/^\d{3,}$/.test(nref(c.ref))).map(c=>+nref(c.ref)),lo=Math.min(...ours),hi=Math.max(...ours);let bankErr=0;const nBE=[];
  pb.forEach(p=>{if(usedP.has(p.id))return;
    if(p.type=='withdrawal'&&ours.length>=2&&/^\d{3,}$/.test(nref(p.ref))&&!/return|unpaid|dishono|bounce/i.test(p.description)&&!cb.some(c=>c.type=='receipt'&&nref(c.ref)==nref(p.ref))&&(+nref(p.ref)<lo-10||+nref(p.ref)>hi+10)){pbS[p.id]='bank_error';bankErr+=p.amount;nBE.push(p);
      add('high','bank_error','Cheque wrongly debited by bank',`Bank statement ${p.date}: ${p.description}. Cheque ${nref(p.ref)} is not from your cheque book (you issued ${lo}-${hi}). The bank has debited it by mistake.`,p.amount,{kind:'flag_bank',key:p.id,label:'Ask the bank to reverse this debit'},null,p.id,'Banks sometimes post another customer\'s cheque to your account. Do not record it in the cash book: ask the bank to reverse it.');return}
    const[cat,label]=classifyPb(p);pbS[p.id]='unrecorded';
    let act,tail='';
    if(truth=='passbook')act={kind:'record_pb',pb_id:p.id,category:cat,label:`Record in cash book as ${cat}`};
    else{act={kind:'flag_bank',key:p.id,label:'Raise a query with the bank'};tail=' Your cash book is the trusted record - verify this item with the bank.'}
    if(p.type=='deposit'){unrIn+=p.amount;nUI.push(p);add('low','unrecorded_credit',label,`Bank statement ${p.date}: ${p.description} - not in cash book.`+tail,p.amount,act,null,p.id,WHY.unrecorded_credit)}
    else{unrOut+=p.amount;nUO.push(p);const dis=cat=='Dishonour';
      add(dis?'high':'medium',dis?'dishonour':'unrecorded_debit',label,`Bank statement ${p.date}: ${p.description} - not in cash book.`+(dis?' Customer owes you this amount again - reverse the sale and chase the party.':'')+tail,p.amount,act,null,p.id,dis?WHY.dishonour:WHY.unrecorded_debit)}});
  const rank={high:0,medium:1,low:2};findings.sort((a,b)=>rank[a.severity]-rank[b.severity]||b.amount-a.amount);
  const dupNet=dupOut-dupIn,nErr=pairs.filter(x=>x.kind=='mismatch').length;
  let startLabel,start,endLabel,actual,L,computed;
  const W7='A cheque that is not yours was debited by the bank by mistake; the bank must reverse it.',W1='Cheques you wrote that the bank has not paid yet.',W2='Cheques you deposited that the bank has not credited yet.',W3='Money the bank added that you have not recorded.',W4='Money the bank took (fees, auto-payments, bounced cheques) that you have not recorded.',W5='Entries where the two records show different amounts.',W6='Entries written twice in the cash book.';
  if(truth=='cashbook'){startLabel='Balance as per cash book';start=cbBal;endLabel='Balance as per passbook (computed)';actual=pbBal;
    L=[['Add: Cheques issued but not yet presented',pendOut,'+',nPO.length,W1],['Less: Cheques deposited but not yet cleared',pendIn,'-',nPI.length,W2],
       ['Add: Credits in passbook not in cash book (interest, direct deposits)',unrIn,'+',nUI.length,W3],['Less: Debits in passbook not in cash book (charges, ECS, dishonour)',unrOut,'-',nUO.length,W4],
       ['Add/(Less): Amount errors in cash book',errNet,'±',nErr,W5],['Add/(Less): Duplicate entries in cash book',dupNet,'±',dup.size,W6],['Less: Cheque wrongly debited by bank (bank error)',bankErr,'-',nBE.length,W7]];
    computed=cbBal+pendOut-pendIn+unrIn-unrOut+errNet+dupNet-bankErr}
  else{startLabel='Balance as per passbook';start=pbBal;endLabel='Balance as per cash book (computed)';actual=cbBal;
    L=[['Less: Cheques issued but not yet presented',pendOut,'-',nPO.length,W1],['Add: Cheques deposited but not yet cleared',pendIn,'+',nPI.length,W2],
       ['Less: Credits in passbook not in cash book (interest, direct deposits)',unrIn,'-',nUI.length,W3],['Add: Debits in passbook not in cash book (charges, ECS, dishonour)',unrOut,'+',nUO.length,W4],
       ['Add/(Less): Amount errors in cash book',-errNet,'±',nErr,W5],['Add/(Less): Duplicate entries in cash book',-dupNet,'±',dup.size,W6],['Add: Cheque wrongly debited by bank (bank error)',bankErr,'+',nBE.length,W7]];
    computed=pbBal-pendOut+pendIn-unrIn+unrOut-errNet-dupNet+bankErr}
  const unexpl=r2(actual-computed),matched=pairs.filter(x=>x.kind!='mismatch').length;
  const stats={cb_count:cb.length,pb_count:pb.length,matched,mismatched:nErr,pending:nPI.length+nPO.length,unrecorded:nUI.length+nUO.length,duplicates:dup.size,
    match_rate:cb.length?Math.round(1000*matched/cb.length)/10:0,high:findings.filter(f=>f.severity=='high').length,fixable:findings.filter(f=>f.action).length,
    attention:findings.filter(f=>f.group=='attention'&&!f.queried).length,timing:findings.filter(f=>f.group=='timing').length,queried:findings.filter(f=>f.queried).length};
  const rec={empty:!cb.length&&!pb.length,truth,period_end:periodEnd,cb_balance:cbBal,pb_balance:pbBal,
    brs:{start_label:startLabel,start,end_label:endLabel,actual,computed:r2(computed),lines:L.map(([label,a,sign,n,why])=>({label,amount:r2(a),sign,n,why})),
      unexplained:unexpl,tied:Math.abs(unexpl)<.01,corrected_cb:r2(cbBal+unrIn-unrOut+errNet+dupNet)},
    stats,findings,cb_status:cbS,pb_status:pbS,links:pairs.map(x=>[x.cb.id,x.pb.id,x.kind])};
  rec.agent_summary=summary(rec);return rec}
function summary(rec){
  if(rec.empty)return['No data loaded yet.'];const s=rec.stats,out=[],tr=rec.truth=='cashbook'?'cash book':'passbook';
  out.push(`Ground truth: your ${tr}. Matched ${s.matched} of ${s.cb_count} cash book entries (${s.match_rate}%).`);
  const hi=rec.findings.filter(f=>f.severity=='high');
  if(hi.length){const k={};hi.forEach(f=>k[f.type]=(k[f.type]||0)+1);
    const nm={mismatch:'amount mismatch(es)',duplicate:'duplicate entr(ies)',dishonour:'dishonoured cheque(s)'};
    out.push('Needs attention: '+Object.entries(k).map(([a,b])=>`${b} ${nm[a]||a}`).join(', ')+'.')}
  if(s.unrecorded)out.push(`${s.unrecorded} bank item(s) (charges, interest, direct deposits) are missing from the cash book.`);
  if(s.pending)out.push(`${s.pending} cheque(s) are simply in transit - normal timing differences.`);
  out.push(rec.brs.tied?'The BRS ties out exactly.':`Unexplained difference of ${inr(rec.brs.unexplained)} - check opening balances.`);
  if(s.fixable)out.push(rec.truth=='passbook'?`I can auto-fix ${s.fixable} item(s) in your cash book with one click.`:`I can raise ${s.fixable} query(ies) for the bank with one click.`);return out}

/* ---- metrics ---- */
const mlabel=k=>{const[y,m]=k.split('-');return MON[+m-1]+' '+y.slice(2)};
function mrange(a,b){let[y,m]=a.split('-').map(Number);const[y2,m2]=b.split('-').map(Number),o=[];
  while(y<y2||(y==y2&&m<=m2)){o.push(`${y}-${String(m).padStart(2,'0')}`);m++;if(m>12){y++;m=1}}return o}
function metrics(){
  const cb=ST.cashbook;if(!cb.length)return{empty:true};
  const ds=cb.map(e=>e.date).sort(),keys=mrange(ds[0].slice(0,7),ds[ds.length-1].slice(0,7)),mo={};
  keys.forEach(k=>mo[k]={revenue:0,fixed:0,variable:0});const catE={},catR={};let receipts=0,payments=0;
  cb.forEach(e=>{const k=kindOf(e),m=mo[e.date.slice(0,7)];if(e.type=='receipt')receipts+=e.amount;else payments+=e.amount;
    if(k=='income'){m.revenue+=e.amount;catR[e.category]=(catR[e.category]||0)+e.amount}
    else if(k=='revenue_minus'){m.revenue-=e.amount;catR['Sales (net of dishonour)']=(catR['Sales (net of dishonour)']||0)-e.amount}
    else if(k=='fixed'||k=='variable'){m[k]+=e.amount;catE[e.category]=(catE[e.category]||0)+e.amount}});
  const rec=reconcile();let adj=0;
  ST.passbook.forEach(p=>{if(rec.pb_status[p.id]=='unrecorded'){const[c]=classifyPb(p);if(NON_PL.has(c.toLowerCase()))return;adj+=p.type=='deposit'?p.amount:-p.amount}});
  const months=keys.map(k=>{const m=mo[k],ex=m.fixed+m.variable,pr=m.revenue-ex;
    return{key:k,label:mlabel(k),revenue:r2(m.revenue),expenses:r2(ex),profit:r2(pr),margin:m.revenue>0?Math.round(1000*pr/m.revenue)/10:0}});
  const rev=sum(months,x=>x.revenue),exp=sum(months,x=>x.expenses),fixed=sum(keys,k=>mo[k].fixed),variable=sum(keys,k=>mo[k].variable);
  const profit=rev-exp,n=months.length,cm=rev>0?(rev-variable)/rev:0,be=cm>0?(fixed/n)/cm:null,[cbBal]=bank(),avgE=exp/n,avgP=profit/n;
  const avg=(l,k)=>l.length?sum(l,x=>x[k])/l.length:0,l3=months.slice(-3),p3=months.slice(-6,-3);
  let growth=null;if(p3.length&&avg(p3,'revenue')>0)growth=Math.round(1000*(avg(l3,'revenue')/avg(p3,'revenue')-1))/10;
  const best=months.reduce((a,b)=>b.profit>a.profit?b:a),worst=months.reduce((a,b)=>b.profit<a.profit?b:a);
  const topE=Object.entries(catE).sort((a,b)=>b[1]-a[1]),topR=Object.entries(catR).sort((a,b)=>b[1]-a[1]);
  const t={revenue:r2(rev),expenses:r2(exp),profit:r2(profit),margin:rev>0?Math.round(1000*profit/rev)/10:0,adjusted_profit:r2(profit+adj),adjustment:r2(adj),
    fixed:r2(fixed),variable:r2(variable),contribution_margin:Math.round(1000*cm)/10,breakeven_monthly:be?r2(be):null,avg_revenue:r2(rev/n),avg_expenses:r2(avgE),avg_profit:r2(avgP),
    cash_balance:cbBal,cash_cover_months:avgE>0?Math.round(10*cbBal/avgE)/10:null,runway_months:avgP<0?Math.round(10*cbBal/-avgP)/10:null,
    receipts:r2(receipts),payments:r2(payments),growth_pct:growth,expense_ratio:rev>0?Math.round(1000*exp/rev)/10:0,months:n};
  t.headline_profit=ST.settings.truth=='passbook'?t.adjusted_profit:t.profit;
  const ins=[];
  if(t.margin>=15)ins.push(['good',`Healthy net margin of ${t.margin}% over ${n} months.`]);
  else if(t.margin>=5)ins.push(['warn',`Net margin is ${t.margin}% - thin. A 5% cost cut would add about ${inr(exp*.05)} a year.`]);
  else ins.push(['bad',`Net margin is only ${t.margin}% - the business is barely covering its costs.`]);
  if(growth!==null)ins.push([growth>0?'good':'bad',`Revenue in the last 3 months is ${Math.abs(growth)}% ${growth>0?'above':'below'} the 3 months before.`]);
  if(topE.length&&exp>0&&topE[0][1]/exp>.5)ins.push(['warn',`${topE[0][0]} is ${Math.round(100*topE[0][1]/exp)}% of all expenses - supplier negotiation is the biggest lever.`]);
  if(be){const cur=months[months.length-1].revenue;ins.push([cur>be?'good':'bad',`Break-even sales are about ${inr(be)} a month; latest month was ${inr(cur)}.`])}
  if(t.cash_cover_months!==null)ins.push([t.cash_cover_months>=1?'good':'bad',`Bank balance covers about ${t.cash_cover_months} month(s) of expenses.`]);
  if(rec.stats.high)ins.push(['bad',`${rec.stats.high} high-severity reconciliation issue(s) are distorting the books.`]);
  if(Math.abs(adj)>.5)ins.push(['warn',`Unrecorded bank items change profit by ${inr(adj)} - adjusted profit is ${inr(profit+adj)}.`]);
  return{empty:false,totals:t,months,expense_breakdown:topE.map(([k,v])=>({name:k,amount:r2(v),pct:exp?Math.round(1000*v/exp)/10:0})),
    revenue_breakdown:topR.map(([k,v])=>({name:k,amount:r2(v)})),best,worst,insights:ins.map(([tone,text])=>({tone,text}))}}

/* ---- projection ---- */
function ols(ys){const n=ys.length;if(!n)return[0,0,0];if(n==1)return[0,ys[0],0];
  const mx=(n-1)/2,my=sum(ys,y=>y)/n;let sxx=0,sxy=0;ys.forEach((y,x)=>{sxx+=(x-mx)**2;sxy+=(x-mx)*(y-my)});
  const sl=sxy/sxx,ic=my-sl*mx;let st=0,sr=0;ys.forEach((y,x)=>{st+=(y-my)**2;sr+=(y-(ic+sl*x))**2});return[sl,ic,st?1-sr/st:0]}
function projection(h=6,ra=0,ea=0){
  const m=metrics();if(m.empty)return{empty:true};const hist=m.months,n=hist.length;
  const[rs,ri,rr]=ols(hist.map(x=>x.revenue)),[es,ei,er]=ols(hist.map(x=>x.expenses));
  let[y,mt]=hist[n-1].key.split('-').map(Number),cash=bank()[0],tot=0,base=0;const fc=[];
  for(let k=1;k<=h;k++){mt++;if(mt>12){y++;mt=1}const x=n-1+k;
    const rv=Math.max(0,ri+rs*x),ex=Math.max(0,ei+es*x);base+=rv-ex;
    const rev=rv*(1+ra/100),exp=ex*(1+ea/100),p=rev-exp;tot+=p;cash+=p;
    fc.push({label:`${MON[mt-1]} ${String(y).slice(2)}`,revenue:r2(rev),expenses:r2(exp),profit:r2(p),cash:r2(cash)})}
  const conf=n<4?'low':(n<8||Math.min(rr,er)<.3?'medium':'high');
  return{empty:false,history:hist,forecast:fc,horizon:h,rev_adj:ra,exp_adj:ea,total_profit:r2(tot),base_profit:r2(base),end_cash:fc[fc.length-1].cash,
    rev_trend_per_month:r2(rs),exp_trend_per_month:r2(es),r2_revenue:Math.round(rr*100)/100,r2_expenses:Math.round(er*100)/100,confidence:conf,
    method:'Linear trend (least squares) on monthly revenue and expenses'}}

/* ---- chat (rule based) ---- */
function chat(q){
  const ql=q.toLowerCase(),m=metrics();
  if(m.empty)return'No data yet. Upload your cash book and passbook CSVs (or pick a sample set) and then ask me anything.';
  const t=m.totals,rec=reconcile(),B=s=>`**${s}**`;
  if(/reconcil|differ|fix|first|attention|transit|cheque|chq|bounc|dishonou?r|unrecorded|mismatch|duplicate|statement|balance|gap|why/.test(ql)&&!/profit|margin|forecast|sales grow|what if/.test(ql)){
    const top=rec.findings.filter(f=>!f.queried).slice(0,5).map(f=>`- ${f.title}: ${inr(f.amount)}`).join('\n');
    const unex=rec.brs.tied?'The statement ties out exactly.':`There is still an unexplained gap of ${inr(Math.abs(rec.brs.unexplained))}.`;
    return summary(rec).filter(x=>!/auto-fix|one click/i.test(x)).map(x=>'- '+x).join('\n')+'\n\n'+B('Start with these:')+'\n'+top+'\n\n'+unex}
  const pcts=[...ql.matchAll(/(\d+(?:\.\d+)?)\s*%/g)];
  if(pcts.length&&/what if|if |suppose|assume|scenario/.test(ql)){
    let rc=0,ec=0,prev=0;
    pcts.forEach((mt,i)=>{const before=ql.slice(prev,mt.index),ns=i+1<pcts.length?pcts[i+1].index:ql.length,after=ql.slice(mt.index+mt[0].length,Math.min(ns,mt.index+mt[0].length+25));prev=mt.index+mt[0].length;
      const kt=/cost|expens|spend|purchase|rent|salar/,kn=/drop|fall|decreas|reduc|cut|lower|less|down|declin|shrink|save/;
      const c=new RegExp(kt.source+'|sales|revenue|income|turnover|'+kn.source+'|grow|increas|rise|up').test(before)?before:after;
      const v=parseFloat(mt[1])*(kn.test(c)?-1:1);if(kt.test(c))ec+=v;else rc+=v});
    const np=t.revenue*(1+rc/100)-t.expenses*(1+ec/100),d=np-t.profit,sg=x=>(x>=0?'+':'')+x;
    return`${B('What-if on the last '+t.months+' months')}\n• Revenue ${sg(rc)}%, expenses ${sg(ec)}%\n• Net profit: ${inr(t.profit)} → ${B(inr(np))} (${d>=0?'+':''}${inr(d)})\n• New margin: ${t.revenue?Math.round(1000*np/(t.revenue*(1+rc/100)))/10:0}%\nTry the sliders in the Projections tab to see it on the forecast.`}
  if(/duplicate/.test(ql)){const d=rec.findings.filter(f=>f.type=='duplicate');return B('Duplicates')+'\n'+(d.length?d.map(f=>`• ${f.title} - ${inr(f.amount)}`).join('\n'):'None found.')}
  if(/dishonou?r|bounce|returned/.test(ql)){const d=rec.findings.filter(f=>f.type=='dishonour');return B('Dishonoured cheques')+'\n'+(d.length?d.map(f=>`• ${f.detail} (${inr(f.amount)})`).join('\n'):'None found.')}
  if(/stale|old cheque|outstanding|pending|not presented|uncleared|not cleared/.test(ql)){const d=rec.findings.filter(f=>f.type=='pending_payment'||f.type=='pending_receipt');
    return B(d.length+' cheque(s) in transit')+'\n'+d.slice(0,8).map(f=>`• ${f.title}: ${f.detail} (${inr(f.amount)})`).join('\n')}
  if(/reconcil|brs|discrepan|mismatch|differ|unmatch|passbook|pass book|bank statement|tally|error|issue/.test(ql)){
    const top=rec.findings.filter(f=>f.severity!='low').slice(0,5);
    let x=B('Reconciliation status')+'\n'+rec.agent_summary.map(s=>'• '+s).join('\n')+`\n\nCash book balance ${inr(rec.cb_balance)} → passbook ${inr(rec.pb_balance)}.`;
    if(top.length)x+='\n\n'+B('Top issues')+'\n'+top.map(f=>`• ${f.title} - ${inr(f.amount)}`).join('\n');return x}
  if(/project|forecast|predict|next|future|expect/.test(ql)){
    const mm=ql.match(/(\d+)\s*month/),h=mm?Math.max(1,Math.min(12,+mm[1])):6,p=projection(h);
    return`${B('Forecast for the next '+h+' months')} (confidence: ${p.confidence})\n• Revenue trend: ${inr(p.rev_trend_per_month)}/month, expense trend: ${inr(p.exp_trend_per_month)}/month\n• Projected net profit: ${B(inr(p.total_profit))}\n• Bank balance by ${p.forecast[h-1].label}: ${inr(p.end_cash)}\n`+p.forecast.map(f=>`  ${f.label}: revenue ${inr(f.revenue)}, profit ${inr(f.profit)}`).join('\n')}
  if(/break.?even|bep/.test(ql))return t.breakeven_monthly?`${B('Break-even')}\n• Fixed costs ≈ ${inr(t.fixed/t.months)}/month\n• Contribution margin ${t.contribution_margin}%\n• Break-even sales ≈ ${B(inr(t.breakeven_monthly)+'/month')}\n• Average actual sales: ${inr(t.avg_revenue)}/month`:'Not enough data for break-even.';
  if(/best|worst|highest|lowest|peak|which month/.test(ql))return`${B('Best month:')} ${m.best.label} - profit ${inr(m.best.profit)} on revenue ${inr(m.best.revenue)}\n${B('Worst month:')} ${m.worst.label} - profit ${inr(m.worst.profit)}`;
  if(/advice|suggest|improve|recommend|insight|health|risk|should/.test(ql))return B('What I\'d flag')+'\n'+m.insights.map(i=>(i.tone=='good'?'✅ ':i.tone=='warn'?'⚠️ ':'🔴 ')+i.text).join('\n');
  if(/profit|margin|earn|loss|net/.test(ql))return`${B('Profit (last '+t.months+' months, cash basis)')}\n• Revenue ${inr(t.revenue)}\n• Expenses ${inr(t.expenses)}\n• Net profit ${B(inr(t.profit))} (${t.margin}% margin)\n• After unrecorded bank items: ${inr(t.adjusted_profit)}\n• Average ${inr(t.avg_profit)}/month`;
  if(/revenue|sales|income|turnover/.test(ql))return`${B('Revenue '+inr(t.revenue))} over ${t.months} months (avg ${inr(t.avg_revenue)}/month)\n`+(t.growth_pct!==null?`• Recent trend: ${t.growth_pct>=0?'+':''}${t.growth_pct}% vs previous 3 months\n`:'')+`• Best month: ${m.best.label}`;
  if(/expens|cost|spend|spent/.test(ql))return`${B('Expenses '+inr(t.expenses))} (${t.expense_ratio}% of revenue)\n`+m.expense_breakdown.slice(0,6).map(e=>`• ${e.name}: ${inr(e.amount)} (${e.pct}%)`).join('\n');
  if(/cash|balance|runway|liquid/.test(ql))return`${B('Cash')}\n• Cash book bank balance ${inr(rec.cb_balance)}\n• Passbook balance ${inr(rec.pb_balance)}\n• Covers about ${t.cash_cover_months} month(s) of expenses`+(t.runway_months?`\n• Runway at current burn: ${t.runway_months} months`:'');
  return`I can help with: ${B('profit & margin')}, ${B('revenue')}, ${B('expenses')}, ${B('reconciliation issues')}, ${B('duplicates')}, ${B('dishonoured cheques')}, ${B('pending cheques')}, ${B('break-even')}, ${B('forecast')}, ${B('cash position')}, ${B('advice')}, and ${B('what-if')} questions (e.g. "What if sales grow 10% and costs fall 5%?").`}

/* ---- scenario generator (mirrors build_demo in app.py) ---- */
const FLAGS=['dishonour','duplicate','transposition','bank_items','direct_deposit','stale','in_transit'];
function mulberry(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function buildDemo(o){
  const F={};FLAGS.forEach(k=>F[k]=true);Object.assign(F,o.flags||{});
  const months=o.months,base=o.base,growth=o.growth,rnd=mulberry(o.seed);
  const uni=(a,b)=>a+(b-a)*rnd(),ri=(a,b)=>a+Math.floor(rnd()*(b-a+1)),pick=a=>a[Math.floor(rnd()*a.length)];
  const cb=[],pb=[];let chq=100200;const END='2026-03-31';
  const pad=n=>String(n).padStart(2,'0'),iso=(y,m,d)=>`${y}-${pad(m)}-${pad(d)}`;
  const addDays=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
  const monthOf=back=>{const idx=2026*12+2-back;return[Math.floor(idx/12),idx%12+1]},pm=back=>monthOf(Math.min(back,months-1)),nxt=()=>String(++chq);
  const cust=['Gupta Electricals','Sharma Agencies','Verma & Sons','Ravi Kumar & Sons','Mithila Stores','Singh Hardware','Patel Distributors','Anand Traders','Jha Enterprises','Kumari Retail'];
  const supp=['Bharat Wholesale','Sunrise Suppliers','National Distributors','Kisan Agro Supplies'];
  const add=(d,part,ref,typ,amt,cat,delay,bank=true,name)=>{amt=r2(amt);cb.push({date:d,particulars:part,ref,type:typ,amount:amt,category:cat});const cd=addDays(d,delay);
    if(bank&&cd<=END){const who=name||part.split('- ').pop();
      const desc=typ=='receipt'?(ref.startsWith('CHQ')?`CHQ DEP ${ref} - ${who}`:`NEFT/UPI CR - ${who}`):(/^\d+$/.test(ref)?`CHQ PAID ${ref} - ${who}`:`NEFT DR - ${who}`);
      pb.push({date:cd,description:desc,ref,type:typ=='receipt'?'deposit':'withdrawal',amount:amt})}};
  const bo=(d,desc,typ,amt,ref='')=>pb.push({date:d,description:desc,ref,type:typ,amount:amt});
  const seasonal={10:1.2,11:1.25,1:.93,2:.95};
  for(let i=0;i<months;i++){const[y,m]=monthOf(months-1-i);
    const sales=base*(1+growth*i)*(seasonal[m]||1)*uni(.95,1.05),w=[0,0,0,0].map(()=>uni(.7,1.3)),ws=w.reduce((a,b)=>a+b,0);
    [3,10,17,25].forEach((day,j)=>{const amt=sales*w[j]/ws,who=pick(cust);
      if(rnd()<.7)add(iso(y,m,day),`Sales - ${who}`,`CHQ${ri(410000,489999)}`,'receipt',amt,'Sales',ri(2,3));
      else add(iso(y,m,day),`Sales - ${who}`,`UTR${ri(1e9,1e10-1)}`,'receipt',amt,'Sales',ri(0,1))});
    const buy=sales*.62*uni(.97,1.03);
    [[6,.55],[19,.45]].forEach(([day,sh])=>{const sp=pick(supp);add(iso(y,m,day),`Purchases - ${sp}`,nxt(),'payment',buy*sh,'Purchases',ri(2,6),true,sp)});
    add(iso(y,m,5),'Rent - Shop premises',nxt(),'payment',60000,'Rent',3,true,'Landlord');
    add(iso(y,m,12),'Utilities - Electricity & water',nxt(),'payment',uni(13500,18500),'Utilities',3,true,'MSEDCL');
    add(iso(y,m,15),'Marketing - Local ads',nxt(),'payment',uni(18000,38000),'Marketing',4,true,'Ad agency');
    add(iso(y,m,22),'Transport - Freight',nxt(),'payment',uni(12000,19000),'Transport',3,true,'Freight carrier');
    add(iso(y,m,1),'Loan interest - Term loan',`ECS-LI-${pad(m)}${y}`,'payment',8500,'Loan Interest',0,true,'Bank loan');
    add(iso(y,m,28),'Salaries - Staff',`NEFT-SAL-${pad(m)}${y}`,'payment',150000,'Salaries',0,true,'Staff payroll');
    if([6,9,12,3].includes(m))add(iso(y,m,15),'Drawings - Proprietor',nxt(),'payment',40000,'Drawings',2,true,'Self');
    if(m==8)add(iso(y,8,9),'Asset purchase - Laptops',nxt(),'payment',85000,'Asset Purchase',3,true,'IT Mart');
    if(F.bank_items){
      if([6,9,12,3].includes(m)){const last=new Date(Date.UTC(y,m,0)).getUTCDate();
        bo(iso(y,m,last),'SMS & service charges incl GST','withdrawal',m==3?708:590);bo(iso(y,m,last),'Interest credited on current account','deposit',Math.round(uni(2800,3700)))}
      if([10,1].includes(m))bo(iso(y,m,10),'ECS DR - LIC insurance premium','withdrawal',12500)}}
  if(F.stale&&months>=3){const[y,m]=pm(4);add(iso(y,m,14),'Repairs - Kumar Electricals','190001','payment',9800,'Repairs',0,false)}
  if(F.dishonour){const[y,m]=pm(3);add(iso(y,m,3),'Sales - Gupta Electricals','CHQ455120','receipt',78000,'Sales',2);
    bo(iso(y,m,12),'CHQ RETURNED UNPAID - Insufficient funds CHQ455120','withdrawal',78000,'RTN455120');bo(iso(y,m,12),'Cheque return charges incl GST','withdrawal',750)}
  if(F.transposition){const[y,m]=pm(2);add(iso(y,m,20),'Purchases - Sharma Agencies','190002','payment',54300,'Purchases',0,false);bo(iso(y,m,23),'CHQ PAID 190002 - Sharma Agencies','withdrawal',45300,'190002')}
  if(F.duplicate){const[y,m]=pm(1);for(let k=0;k<2;k++)cb.push({date:iso(y,m,8),particulars:'Utilities - Electricity bill',ref:'190003',type:'payment',amount:16820,category:'Utilities'});
    bo(iso(y,m,11),'CHQ PAID 190003 - MSEDCL','withdrawal',16820,'190003')}
  if(F.direct_deposit){const[y,m]=pm(1);bo(iso(y,m,14),'NEFT CR - Ravi Kumar & Sons','deposit',42500,'UTR9988776655')}
  if(F.in_transit){add('2026-03-30','Sales - Anand Traders','CHQ471230','receipt',64000,'Sales',3);add('2026-03-29','Transport - Safe Express','190004','payment',17400,'Transport',5);add('2026-03-30','Marketing - Daily ad insert','190005','payment',26500,'Marketing',5)}
  return{cb,pb}}

/* ---- router ---- */
const coll=k=>{if(k!='cashbook'&&k!='passbook')throw new Error('Not found: '+k);return[ST[k],k=='cashbook'?'c':'p']};
const SAMPLE={cashbook:`date,particulars,ref,type,amount,category
2026-03-03,Sales - Gupta Electricals,CHQ410001,receipt,125000,Sales
2026-03-05,Rent - Shop premises,100501,payment,60000,Rent
2026-03-06,Purchases - Bharat Wholesale,100502,payment,210000,Purchases
2026-03-10,Sales - Verma & Sons,UTR1234567890,receipt,98000,Sales
2026-03-28,Salaries - Staff,NEFT-SAL-0326,payment,150000,Salaries
`,passbook:`date,description,ref,type,amount
2026-03-05,CHQ DEP CHQ410001 - Gupta Electricals,CHQ410001,deposit,125000
2026-03-09,CHQ PAID 100501 - Landlord,100501,withdrawal,60000
2026-03-10,NEFT CR - Verma & Sons,UTR1234567890,deposit,98000
2026-03-28,NEFT DR - Staff payroll,NEFT-SAL-0326,withdrawal,150000
2026-03-31,SMS & service charges incl GST,,withdrawal,708
`};
const api=async function(url,opt={}){
  const u=new URL(url,'http://x'),path=u.pathname,method=(opt.method||'GET').toUpperCase();
  let body={};if(typeof opt.body=='string'){try{body=JSON.parse(opt.body)}catch(e){}}
  let mm;
  if(path=='/api/state')return JSON.parse(JSON.stringify({company:ST.company,cb_open:ST.cb_open,pb_open:ST.pb_open,cashbook:ST.cashbook,passbook:ST.passbook,settings:ST.settings,queried:ST.queried,categories:CATEGORIES,llm:false}));
  if(path=='/api/demo'){if(typeof window!=='undefined'&&window.DEMO){const d=JSON.parse(JSON.stringify(window.DEMO));Object.assign(ST,{cb_open:d.cb_open,pb_open:d.pb_open,cashbook:d.cashbook,passbook:d.passbook,seq:d.seq,queried:[],company:ST.company||d.company});return{ok:true}}
    return api('/api/generate',{method:'POST',body:'{}'})}
  if(path=='/api/generate'){const cl=(v,a,b)=>Math.max(a,Math.min(b,v));
    const o={months:cl(Math.trunc(+body.months||12),3,24),base:cl(+body.base||950000,1e5,5e6),growth:cl((body.growth_pct===undefined?1.7:+body.growth_pct)/100,-.05,.08),
      seed:Number.isFinite(+body.seed)?Math.trunc(+body.seed):11,flags:body.flags||{}};
    const{cb,pb}=buildDemo(o),open=Math.max(1e5,Math.round(o.base*.6/1000)*1000);
    ST.cashbook=[];ST.passbook=[];ST.seq=0;ST.queried=[];ST.cb_open=ST.pb_open=open;ST.company=ST.company||'Mithila Traders (demo)';
    cb.sort((a,b)=>cmp(a.date,b.date)).forEach(e=>ST.cashbook.push({id:nid('c'),...e}));pb.sort((a,b)=>cmp(a.date,b.date)).forEach(e=>ST.passbook.push({id:nid('p'),...e}));
    return{ok:true,cashbook:ST.cashbook.length,passbook:ST.passbook.length}}
  if(path=='/api/reset'){ST={company:'',cb_open:0,pb_open:0,cashbook:[],passbook:[],seq:0,settings:{...DEF},queried:[]};return{ok:true}}
  if(path=='/api/settings'){const S=ST.settings;['cb_open','pb_open'].forEach(k=>{if(k in body)ST[k]=parseAmount(body[k])});
    if(body.company)ST.company=String(body.company).slice(0,60);
    if('truth' in body){if(body.truth!='passbook'&&body.truth!='cashbook')throw new Error('truth must be passbook or cashbook');S.truth=body.truth}
    if(body.level=='beginner'||body.level=='pro')S.level=body.level;
    if('window_days' in body)S.window_days=Math.max(1,Math.min(60,+body.window_days));
    if('stale_days' in body)S.stale_days=Math.max(30,Math.min(365,+body.stale_days));
    if('goals' in body){const g=body.goals.filter(x=>['reconcile','insights','forecast','chat'].includes(x));S.goals=g.length?g:['reconcile']}
    if('business' in body)S.business=String(body.business).slice(0,40);
    if('onboarded' in body)S.onboarded=!!body.onboarded;return{ok:true}}
  if(path=='/api/_context')return chatContext();
  if(path=='/api/_needcat'){return{items:(body.rows||[]).filter(r=>{try{return /^other (expense|income)$/i.test(clean('cashbook',{...r,category:r.category||''}).category)}catch(x){return false}}).map(r=>r.particulars)}}
  if(path=='/api/reconcile')return reconcile();
  if(path=='/api/metrics')return metrics();
  if(path=='/api/projection'){const g=k=>+u.searchParams.get(k)||0;return projection(Math.max(1,Math.min(12,g('months')||6)),g('rev'),g('exp'))}
  if(path=='/api/chat'){const q=String(body.message||'').trim().slice(0,500);if(!q)throw new Error('Empty message');return{answer:chat(q),mode:'rules'}}
  if(path=='/api/apply'){let done=0;(body.actions||[body]).forEach(a=>{
    if(a.kind=='delete_cb'){const n=ST.cashbook.length;ST.cashbook=ST.cashbook.filter(e=>e.id!=a.cb_id);done+=n!=ST.cashbook.length}
    else if(a.kind=='set_cb_amount'){ST.cashbook.forEach(e=>{if(e.id==a.cb_id){e.amount=r2(+a.amount);done++}})}
    else if(a.kind=='flag_bank'){if(!ST.queried.includes(a.key))ST.queried.push(a.key);done++}
    else if(a.kind=='record_pb'){const p=ST.passbook.find(x=>x.id==a.pb_id);if(p){ST.cashbook.push({id:nid('c'),date:p.date,particulars:p.description,ref:p.ref,type:p.type=='deposit'?'receipt':'payment',amount:p.amount,category:a.category||'Other Expense'});done++}}});
    return{ok:true,applied:done}}
  if(mm=path.match(/^\/api\/import\/(\w+)$/)){const[lst,pre]=coll(mm[1]);const good=[],errors=[];
    (body.rows||[]).forEach((r,i)=>{try{good.push(clean(mm[1],r))}catch(x){errors.push(`Row ${i+1}: ${x.message}`)}});
    if(!good.length)throw new Error('No valid rows to import');
    lst.length=0;ST.queried=[];good.forEach(r=>lst.push({id:nid(pre),...r}));if(!ST.company)ST.company='Uploaded data';
    return{ok:true,imported:good.length,errors:errors.slice(0,10)}}
  if(mm=path.match(/^\/api\/upload\/(\w+)$/)){const[lst,pre]=coll(mm[1]);const f=opt.body.get('file');if(!f)throw new Error('No file received');
    const{rows,errors}=parseCsv(await f.text(),mm[1]);
    if(!rows.length)throw new Error('No valid rows found. '+(errors[0]||'Check the column headers (see sample CSV).'));
    lst.length=0;ST.queried=[];rows.forEach(r=>lst.push({id:nid(pre),...r}));if(!ST.company)ST.company='Uploaded data';return{ok:true,imported:rows.length,errors:errors.slice(0,10)}}
  if(mm=path.match(/^\/api\/(cashbook|passbook)(?:\/(\w+))?$/)){const[lst,pre]=coll(mm[1]),id=mm[2];
    if(method=='POST'){const r={id:nid(pre),...clean(mm[1],body)};lst.push(r);return r}
    const i=lst.findIndex(e=>e.id==id);if(i<0)throw new Error('Not found: '+id);
    if(method=='PUT'){lst[i]={id,...clean(mm[1],body)};return lst[i]}
    if(method=='DELETE'){lst.splice(i,1);return{ok:true}}}
  throw new Error('Not found: '+path)};

const chatContext=()=>{const m=metrics(),r=reconcile(),p=projection(6);if(m.empty)return null;
  return{company:ST.company,totals:m.totals,months:m.months,top_expenses:(m.expense_breakdown||[]).slice(0,6),
    reconciliation:{stats:r.stats,brs:r.brs,agent_summary:r.agent_summary,findings:r.findings.slice(0,20).map(f=>({severity:f.severity,title:f.title,detail:f.detail,amount:f.amount}))},
    projection_next_6_months:p.forecast,projection_confidence:p.confidence}};
const demoCsv=kind=>{const{cb,pb}=buildDemo({months:12,base:950000,growth:.017,seed:11,flags:{}}),q=v=>/[",\n]/.test(String(v))?'"'+String(v).replace(/"/g,'""')+'"':String(v);
  const rows=kind=='cashbook'?[['date','particulars','ref','type','amount','category'],...cb.sort((a,b)=>cmp(a.date,b.date)).map(x=>[x.date,x.particulars,x.ref,x.type,x.amount,x.category])]:
    [['date','description','ref','type','amount'],...pb.sort((a,b)=>cmp(a.date,b.date)).map(x=>[x.date,x.description,x.ref,x.type,x.amount])];
  return rows.map(r=>r.map(q).join(',')).join('\n')+'\n'};
const API={api,clean,SAMPLE,CATEGORIES,chatContext,demoCsv,buildDemo,getState:()=>ST};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else{root.api=api;root.SAMPLE_CSV=SAMPLE}
})(typeof window!=='undefined'?window:globalThis);
