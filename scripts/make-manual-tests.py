import csv, io, random, datetime as dt, os, json
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','sample_data','manual_tests'); os.makedirs(OUT,exist_ok=True)
D=lambda d: dt.date(2026,11,d)

def indian(n):
    neg=n<0; n=abs(n); s='%.2f'%n; i,f=s.split('.')
    if len(i)>3:
        h,t=i[:-3],i[-3:]; parts=[]
        while len(h)>2: parts.insert(0,h[-2:]); h=h[:-2]
        if h: parts.insert(0,h)
        i=','.join(parts+[t])
    return ('-' if neg else '')+i+'.'+f

def swap(n):
    s=str(int(n)); t=list(s); t[1],t[2]=t[2],t[1]; return float(''.join(t))

def build(seed, opening, cust, supp, n_in, n_out, chq0, lo, hi, inj):
    """inj: dict of planted differences. Returns cash book rows, bank rows, key."""
    R=random.Random(seed); recs=[]; chq=chq0
    for _ in range(n_in):
        d=R.randint(1,24); p=R.choice(cust); a=R.randrange(lo,hi,100)
        mode=R.choice(['chq','chq','neft','cash'])
        ref={'chq':'%06d'%R.randint(300000,399999),'neft':'UTR%09d'%R.randint(10**8,10**9-1),'cash':''}[mode]
        recs.append(dict(d=D(d),party=p,typ='in',amt=a,mode=mode,ref=ref))
    for _ in range(n_out):
        d=R.randint(1,24); p=R.choice(supp); a=R.randrange(lo,hi,100); chq+=1
        recs.append(dict(d=D(d),party=p,typ='out',amt=a,mode='chq',ref=str(chq)))
    recs.sort(key=lambda r:(r['d'],r['typ']))
    cb,bank,key=[],[],[]
    for i,r in enumerate(recs):
        c=dict(r)
        if inj.get('transpose')==i:
            c['amt']=swap(r['amt']); key.append(('Amount error in cash book (digits swapped)',f"{r['party']} cheque {r['ref']}: written {indian(c['amt'])}, bank paid {indian(r['amt'])}",(c['amt']-r['amt']) if r['typ']=='out' else (r['amt']-c['amt'])))
        cb.append(c)
        lag=R.randint(1,3) if r['mode']=='chq' else 0
        b=dict(r,d=r['d']+dt.timedelta(days=lag))
        bank.append(b)
        if inj.get('dishonour')==i:
            bank.append(dict(d=b['d']+dt.timedelta(days=4),party=r['party'],typ='out',amt=r['amt'],mode='return',ref=r['ref']))
            key.append(('Cheque dishonoured (bounced)',f"{r['party']} cheque {r['ref']} returned unpaid by bank",-r['amt']))
    if 'duplicate' in inj:
        c=dict(cb[inj['duplicate']]); cb.append(c)
        key.append(('Duplicate entry in cash book',f"{c['party']} {indian(c['amt'])} entered twice",(-c['amt'] if c['typ']=='in' else c['amt'])))
    for party,day,amt in inj.get('not_presented',[]):
        chq+=1; cb.append(dict(d=D(day),party=party,typ='out',amt=amt,mode='chq',ref=str(chq)))
        key.append(('Cheque issued, not yet presented',f"{party} cheque {chq} dated {day} Nov",amt))
    for party,day,amt in inj.get('not_cleared',[]):
        ref='%06d'%R.randint(400000,499999); cb.append(dict(d=D(day),party=party,typ='in',amt=amt,mode='chq',ref=ref))
        key.append(('Cheque deposited, not yet cleared',f"{party} cheque {ref} dated {day} Nov",-amt))
    for label,day,amt,typ in inj.get('bank_only',[]):
        bank.append(dict(d=D(day),party=label,typ=typ,amt=amt,mode='bank',ref=''))
        key.append(('Credited by bank, not in cash book' if typ=='in' else 'Debited by bank, not in cash book',label,amt if typ=='in' else -amt))
    for label,day,amt,ref in inj.get('bank_error',[]):
        bank.append(dict(d=D(day),party=label,typ='out',amt=amt,mode='chq',ref=ref))
        key.append(('Bank error: cheque not issued by us',f"Cheque {ref} debited by mistake",-amt))
    cb.sort(key=lambda r:(r['d'],r['typ'])); bank.sort(key=lambda r:(r['d'],r['typ']))
    bal=opening
    for x in cb: bal+=x['amt'] if x['typ']=='in' else -x['amt']; x['bal']=bal
    cbc=bal; bal=opening
    for x in bank: bal+=x['amt'] if x['typ']=='in' else -x['amt']; x['bal']=bal
    pbc=bal
    calc=cbc+sum(k[2] for k in key)
    assert abs(calc-pbc)<.01,(seed,calc,pbc)
    return cb,bank,dict(opening=opening,cb_close=cbc,pb_close=pbc,items=key)

def bdesc(x):
    if x['mode']=='return': return f"CHQ RETURNED UNPAID {x['ref']} - {x['party']}"
    if x['mode']=='bank': return x['party']
    if x['mode']=='cash': return f"CASH DEPOSIT - {x['party']}" if x['typ']=='in' else f"CASH WDL - {x['party']}"
    if x['mode']=='neft': return f"NEFT CR-{x['party'].upper()}" if x['typ']=='in' else f"NEFT DR-{x['party'].upper()}"
    return f"CLG CHQ {x['ref']} {x['party']}" if x['typ']=='in' else f"CHQ PAID {x['ref']} {x['party']}"
def cpart(x): return ('Received from ' if x['typ']=='in' else 'Paid to ')+x['party']+(' (cash)' if x['mode']=='cash' else '')

def write(name,rows,delim=',',pre=None,post=None):
    b=io.StringIO(); w=csv.writer(b,delimiter=delim,lineterminator='\n')
    for r in (pre or []): w.writerow(r)
    for r in rows: w.writerow(r)
    for r in (post or []): w.writerow(r)
    open(os.path.join(OUT,name),'w',encoding='utf-8').write(b.getvalue())

KEY={}
# ---------------- SET 1: totally correct ----------------
cb,bk,k=build(101,150000,['Ranchi Public School','Hotel Yuvraj','Kumar Caterers'],['Sports World Kolkata','Nike Dealer Patna','Ranchi Packaging'],8,6,700100,4000,40000,{})
write('set1_correct_cashbook.csv',[['date','particulars','ref','type','amount','balance']]+[[x['d'].isoformat(),cpart(x),x['ref'],'receipt' if x['typ']=='in' else 'payment','%.2f'%x['amt'],'%.2f'%x['bal']] for x in cb])
write('set1_correct_passbook.csv',[['date','description','ref','type','amount','balance']]+[[x['d'].isoformat(),bdesc(x),x['ref'],'deposit' if x['typ']=='in' else 'withdrawal','%.2f'%x['amt'],'%.2f'%x['bal']] for x in bk])
KEY['set1']=dict(title='Birsa Sports Store',noise='None. Clean files. Every entry appears in both books; cheques simply reach the bank 1 to 3 days later.',**k)

# ---------------- SET 2: bank-statement noise ----------------
cb,bk,k=build(202,240000,['Gupta & Sons','Tata Steel Canteen','Mahavir Traders','Jain Brothers'],['Hindustan Unilever Dist.','ITC Stockist','Amul Agency'],10,7,51230,5000,90000,
  dict(not_presented=[('Amul Agency',28,18500)],bank_only=[('SMS ALERT CHGS + GST',30,118,'out'),('INT PD ON SB A/C',30,1462,'in')]))
pre=[['STATE BANK OF INDIA'],['Branch: Main Road, Ranchi'],['Account Name: MAHESH GENERAL STORE'],['Account No: XXXXXXX4471'],['Statement from 01/11/2026 to 30/11/2026'],[]]
write('set2_noisy_bank_passbook.csv',[['Txn Date','Value Date','Description','Ref No./Cheque No.','Debit','Credit','Balance']]+[[x['d'].strftime('%d/%m/%y'),x['d'].strftime('%d/%m/%y'),bdesc(x),x['ref'],indian(x['amt']) if x['typ']=='out' else '',indian(x['amt']) if x['typ']=='in' else '',indian(x['bal'])] for x in bk],
  pre=pre,post=[[],['','','Total','',indian(sum(x['amt'] for x in bk if x['typ']=='out')),indian(sum(x['amt'] for x in bk if x['typ']=='in')),''],['*** End of Statement ***']])
write('set2_noisy_bank_cashbook.csv',[['Date','Particulars','Cheque No','Receipts (Rs)','Payments (Rs)','Balance (Rs)']]+[[x['d'].strftime('%d/%m/%Y'),cpart(x),x['ref'],indian(x['amt']) if x['typ']=='in' else '',indian(x['amt']) if x['typ']=='out' else '',indian(x['bal'])] for x in cb])
KEY['set2']=dict(title='Mahesh General Store',noise='Bank-statement header lines at the top, Total and End-of-statement lines at the bottom, Indian commas (1,25,000.00), two date columns, dd/mm/yy dates.',**k)

# ---------------- SET 3: textbook two-sided cash book ----------------
cb,bk,k=build(303,60000,['Rakesh','Sunita','Imran','Pooja'],['Gyan Prakashan','Bharti Paper Mart','Electricity Board'],7,5,401,3000,20000,
  dict(dishonour=2,not_cleared=[('Deepak',29,6800)],bank_only=[('By Interest allowed',30,720,'in'),('To Bank charges',30,200,'out')]))
dr=[x for x in cb if x['typ']=='in']; cr=[x for x in cb if x['typ']=='out']
fd=lambda x,first: (x['d'].strftime('Nov %-d') if first else str(x['d'].day))
left=[('Nov 1','To Balance b/d','',k['opening'])]+[(str(x['d'].day),f"To {x['party']} ({'cheque' if x['mode']=='chq' else 'cash' if x['mode']=='cash' else 'NEFT'})",'',x['amt']) for x in dr]
right=[(str(x['d'].day),f"By {x['party']} (Ch. {x['ref']})",'',x['amt']) for x in cr]+[('30','By Balance c/d','',k['cb_close'])]
tot=max(sum(r[3] for r in left),sum(r[3] for r in right)); n=max(len(left),len(right))
rows=[['Shree Ram Book House'],['Dr.','CASH BOOK (Bank Column) · November 2026','','','','','','Cr.'],['Date','Particulars','L.F.','Bank ₹','Date','Particulars','L.F.','Bank ₹']]
for i in range(n):
    l=left[i] if i<len(left) else ('','','','');r=right[i] if i<len(right) else ('','','','')
    rows.append([l[0],l[1],l[2],('%d'%l[3]) if l[3]!='' else '',r[0],r[1],r[2],('%d'%r[3]) if r[3]!='' else ''])
rows+= [['','','','%d'%tot,'','','','%d'%tot],['Dec 1','To Balance b/d','','%d'%k['cb_close'],'','','','']]
write('set3_textbook_cashbook.csv',rows)
pb=[['Shree Ram Book House · Pass Book · November 2026'],['Date','Particulars','','Withdrawals (Dr) ₹','Deposits (Cr) ₹','Balance ₹'],['1 Nov','Opening balance','','','','%d'%k['opening']]]
for x in bk:
    t=bdesc(x); t=('By '+(f"Clearing: {x['party']}" if x['mode']=='chq' else 'Cash' if x['mode']=='cash' else 'NEFT '+x['party'])) if x['typ']=='in' and x['mode'] not in ('bank',) else t
    if x['typ']=='out' and x['mode']=='chq': t=f"To Chq {x['ref']} {x['party']}"
    if x['mode']=='return': t=f"To Chq returned unpaid: {x['party']}"
    pb.append([x['d'].strftime('%-d %b'),t,'','%d'%x['amt'] if x['typ']=='out' else '','%d'%x['amt'] if x['typ']=='in' else '','%d'%x['bal']])
write('set3_textbook_passbook.csv',pb)
KEY['set3']=dict(title='Shree Ram Book House',noise='School-textbook layout: two-sided cash book (Dr receipts | Cr payments in one row), To/By wording, Balance b/d and c/d rows, dates written as "Nov 1" then only the day. Pass book uses To/By too.',**k)

# ---------------- SET 4: semicolon, Dr/Cr, signed amounts ----------------
cb,bk,k=build(404,320000,['Birla Motors','Shiv Garage','Doranda Transport','Kisan Tractors'],['Bosch Agency','Exide Batteries','Castrol Dealer'],10,7,880200,8000,95000,
  dict(transpose=4,duplicate=6,not_presented=[('Castrol Dealer',27,24600)],bank_only=[('ECS DR LIC PREMIUM 1126',12,7800,'out')]))
write('set4_drcr_semicolon_cashbook.csv',[['Date','Narration','Ref No','Dr/Cr','Amount (₹)','Balance (₹)']]+[[x['d'].strftime('%d-%b-%Y'),cpart(x),x['ref'],'Dr' if x['typ']=='in' else 'Cr','₹'+indian(x['amt']),'₹'+indian(x['bal'])] for x in cb],delim=';')
write('set4_drcr_semicolon_passbook.csv',[['Value Dt','Transaction Details','Chq No','Amount','Running Bal']]+[[x['d'].strftime('%d-%b-%Y'),bdesc(x),x['ref'],('%.2f'%x['amt']) if x['typ']=='in' else ('-%.2f'%x['amt']),'%.2f'%x['bal']] for x in bk])
KEY['set4']=dict(title='Ranchi Auto Spares',noise='Cash book is semicolon-separated with a Dr/Cr column and ₹ signs; pass book has one signed Amount column (minus = withdrawal) and dates like 05-Nov-2026.',**k)

# ---------------- SET 5: overdraft ----------------
cb,bk,k=build(505,-85000,['Hazaribagh Hardware','Jamshedpur Builders','Bokaro Cement Works'],['Steel House','UltraTech Dealer','Asian Paints Depot'],8,7,610400,6000,45000,
  dict(not_presented=[('Asian Paints Depot',28,15200)],not_cleared=[('Bokaro Cement Works',30,9800)],bank_only=[('INTEREST ON OVERDRAFT NOV',30,1240,'out'),('ECS DR TERM LOAN EMI',10,12500,'out'),('NEFT CR - DIRECT DEPOSIT JAMSHEDPUR BUILDERS',22,8000,'in')]))
odb=lambda v: indian(abs(v))+(' Dr' if v<0 else ' Cr')
write('set5_overdraft_passbook.csv',[['Date','Particulars','Chq No','Withdrawals','Deposits','Balance']]+[['01/11/2026','OPENING BALANCE (OVERDRAFT)','','','',odb(k['opening'])]]+[[x['d'].strftime('%d/%m/%Y'),bdesc(x),x['ref'],indian(x['amt']) if x['typ']=='out' else '',indian(x['amt']) if x['typ']=='in' else '',odb(x['bal'])] for x in bk])
write('set5_overdraft_cashbook.csv',[['Date','Particulars','Ref','Receipts','Payments','Balance']]+[['01/11/2026','Opening balance (overdraft)','','','','(%s)'%indian(abs(k['opening']))]]+[[x['d'].strftime('%d/%m/%Y'),cpart(x),x['ref'],'%.2f'%x['amt'] if x['typ']=='in' else '','%.2f'%x['amt'] if x['typ']=='out' else '',('(%s)'%indian(abs(x['bal']))) if x['bal']<0 else indian(x['bal'])] for x in cb])
KEY['set5']=dict(title='Kosi Construction Supplies',noise='Overdraft account: the bank balance is shown as "85,000.00 Dr", the cash book shows negative balances in brackets (85,000.00). Opening balance is written as a row.',**k)

# ---------------- SET 6: adversarial layout ----------------
cb,bk,k=build(606,410000,['Gupta, Sons & Co.','Mithila Agro','Santhal Seeds','Kisan Seva Kendra'],['IFFCO Distributor','State Seeds Corp','Agro Chem Traders'],11,7,120,9000,99000,
  dict(transpose=3,dishonour=6,not_cleared=[('Mithila Agro',29,21500)],bank_only=[('Dividend collected',25,3300,'in'),('Account maintenance charges incl GST',30,590,'out')],bank_error=[('CHQ PAID 000987 OTHER PARTY',19,4750,'000987')]))
rows=[['Jharkhand Agro Traders - Bank Ledger (exported)'],['Printed on 01-12-2026','',''],[],['Amount','Dr/Cr','Date','Narration','Voucher No','Branch']]
for x in cb:
    rows.append([indian(x['amt']),'Dr' if x['typ']=='in' else 'Cr',x['d'].strftime('%d.%m.%Y'),cpart(x).lower() if x['amt']%2 else cpart(x),(('CHQ NO 000%s'%x['ref']) if x['typ']=='out' else x['ref']),'Ranchi'])
    if x['amt']%3==0: rows.append([])
rows.append(['Balance as per cash book',indian(k['cb_close'])])
write('set6_messy_layout_cashbook.csv',rows)
pb=[['Account statement'],['Jharkhand Agro Traders','A/c 5521'],[],['Narration','Withdrawal Amt.','Deposit Amt.','Closing Balance','Txn Date','Chq./Ref.No.']]
for x in bk:
    ref=x['ref']; ref=('000'+ref) if (x['typ']=='out' and x['mode']=='chq' and len(ref)<6) else ref
    pb.append([bdesc(x),indian(x['amt']) if x['typ']=='out' else '',indian(x['amt']) if x['typ']=='in' else '',indian(x['bal']),x['d'].strftime('%d.%m.%Y'),ref])
pb.append(['Balance as per pass book','','',indian(k['pb_close']),'',''])
write('set6_messy_layout_passbook.csv',pb)
KEY['set6']=dict(title='Jharkhand Agro Traders',noise='Hardest layout: columns in an unusual order (Amount first, Date in the middle), title lines and a blank row above the header, extra Branch column, some narrations in lower case, blank lines between entries, cheque numbers written "CHQ NO 000123" in the cash book but "000123" in the bank, a comma inside a party name, and "Balance as per…" lines at the bottom.',**k)

json.dump(KEY,open(os.path.join(OUT,'key.json'),'w'),indent=1,default=str)
for s,v in KEY.items(): print(s,v['title'],'cb',v['cb_close'],'pb',v['pb_close'],'items',len(v['items']))
