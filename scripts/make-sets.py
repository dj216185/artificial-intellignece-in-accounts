#!/usr/bin/env python3
"""Generates 5 realistic cash book + passbook pairs, each with only 4-5 planted differences (incl. cheques in transit)."""
import csv, io, random, datetime as dt, os, json

OUT = os.path.join(os.path.dirname(__file__), '..', 'sample_data', 'sets')
os.makedirs(OUT, exist_ok=True)
D = lambda s: dt.date.fromisoformat(s)

def swap_digits(n):
    s = str(int(n)); i = len(s) - 3 if len(s) > 3 else 0
    t = list(s); a = i; b = i + 1
    t[a], t[b] = t[b], t[a]
    return float(''.join(t)) if ''.join(t) != s else n + 900

def build(spec):
    rnd = random.Random(spec['seed'])
    recs = []  # cash book truth
    chq = spec['chq0']
    cust, supp, exp_ = spec['customers'], spec['suppliers'], spec['expenses']
    days = list(range(1, 27))
    # sales: cheque and NEFT receipts
    for i in range(spec['n_sales']):
        d = D('2026-11-%02d' % rnd.choice(days)); party = rnd.choice(cust)
        amt = rnd.choice(range(spec['lo'], spec['hi'], 500))
        if rnd.random() < .55:
            chq += rnd.randint(7, 31); recs.append(dict(d=d, party=party, cat='Sales', typ='receipt', amt=amt, mode='chq', ref='CHQ%06d' % (chq + 410000)))
        else:
            recs.append(dict(d=d, party=party, cat='Sales', typ='receipt', amt=amt, mode='neft', ref='UTR%012d' % rnd.randint(10**11, 10**12 - 1)))
    pc = spec['pchq0']
    for i in range(spec['n_purch']):
        d = D('2026-11-%02d' % rnd.choice(days)); party = rnd.choice(supp)
        amt = rnd.choice(range(spec['lo'], spec['hi'], 500))
        pc += rnd.randint(1, 3)
        recs.append(dict(d=d, party=party, cat='Purchases', typ='payment', amt=amt, mode='chq', ref=str(pc)))
    # fixed monthly items
    recs.append(dict(d=D('2026-11-05'), party=spec['landlord'], cat='Rent', typ='payment', amt=spec['rent'], mode='chq', ref=str(pc := pc + 1)))
    recs.append(dict(d=D('2026-11-28'), party='Staff', cat='Salaries', typ='payment', amt=spec['salary'], mode='neft', ref='NEFT-SAL-1126'))
    recs.append(dict(d=D('2026-11-12'), party=spec['utility'], cat='Utilities', typ='payment', amt=rnd.choice(range(4000, 9000, 50)), mode='neft', ref='UTR%012d' % rnd.randint(10**11, 10**12 - 1)))
    for lbl, amt in spec.get('extra', []):
        recs.append(dict(d=D('2026-11-%02d' % rnd.choice(days)), party=lbl, cat='Other Expense', typ='payment', amt=amt, mode='neft', ref='UTR%012d' % rnd.randint(10**11, 10**12 - 1)))

    bank, cb = [], []
    inject = dict(spec['inject'])
    if inject.get('dishonour') is not None:
        inject['dishonour'] = [i for i, r in enumerate(recs) if r['mode'] == 'chq' and r['typ'] == 'receipt'][inject['dishonour']]
        assert inject.get('mismatch') != inject['dishonour'], 'mismatch and dishonour hit the same entry'
    for r in recs:
        c = dict(r)
        # planted mismatch: cash book carries a typing error
        if inject.get('mismatch') is not None and r is recs[inject['mismatch']]:
            c['amt'] = swap_digits(r['amt'])
        cb.append(c)
        # bank side
        if r['mode'] == 'chq':
            lag = rnd.randint(1, 3) if r['typ'] == 'receipt' else rnd.randint(2, 6)
            bd = r['d'] + dt.timedelta(days=lag)
        else:
            bd = r['d']
        desc = ('CHQ DEP %s - %s' % (r['ref'], r['party']) if r['typ'] == 'receipt' else 'CHQ PAID %s - %s' % (r['ref'], r['party'])) if r['mode'] == 'chq' else ('NEFT CR - %s' % r['party'] if r['typ'] == 'receipt' else 'NEFT DR - %s' % r['party'])
        if inject.get('dishonour') is not None and r is recs[inject['dishonour']]:
            assert r['mode'] == 'chq' and r['typ'] == 'receipt', 'dishonoured item must be a deposited cheque'
            bank.append(dict(d=bd, desc=desc, ref=r['ref'], typ='deposit', amt=r['amt']))
            bank.append(dict(d=bd + dt.timedelta(days=5), desc='CHQ RETURNED UNPAID %s - %s' % (r['ref'], r['party']), ref=r['ref'], typ='withdrawal', amt=r['amt']))
            continue
        bank.append(dict(d=bd, desc=desc, ref=r['ref'], typ='deposit' if r['typ'] == 'receipt' else 'withdrawal', amt=r['amt']))
    # planted differences that live only in the cash book
    if inject.get('duplicate') is not None:
        c = dict(cb[inject['duplicate']]); cb.append(c)
    # in-transit items (cash book only)
    for lbl, day, typ, amt in spec.get('transit', []):
        ref = 'CHQ%06d' % rnd.randint(450000, 499999) if typ == 'receipt' else str(pc := pc + 2)
        cb.append(dict(d=D('2026-11-%02d' % day), party=lbl, cat='Sales' if typ == 'receipt' else 'Purchases', typ=typ, amt=amt, mode='chq', ref=ref))
    # planted differences that live only in the bank
    for kind, day, label, amt in spec.get('bank_only', []):
        t = 'deposit' if kind in ('interest', 'direct') else 'withdrawal'
        ref = 'UTR%012d' % rnd.randint(10**11, 10**12 - 1) if kind == 'direct' else ('ECS-%s-1126' % label[:3].upper() if kind == 'ecs' else '')
        bank.append(dict(d=D('2026-11-%02d' % day), desc=label, ref=ref, typ=t, amt=amt))
    cb.sort(key=lambda x: (x['d'], x['ref'])); bank.sort(key=lambda x: (x['d'], x['desc']))
    # running balances
    ob = spec['open']; b = ob
    for x in cb:
        b += x['amt'] if x['typ'] == 'receipt' else -x['amt']; x['bal'] = b
    b = ob
    for x in bank:
        b += x['amt'] if x['typ'] == 'deposit' else -x['amt']; x['bal'] = b
    return cb, bank

def fmt_date(d, style):
    return {'iso': d.isoformat(), 'dmy': d.strftime('%d/%m/%Y'), 'dmony': d.strftime('%d-%b-%Y')}[style]
def indian(n, dec=True):
    s = '%.2f' % n if dec else '%d' % n
    i, _, f = s.partition('.'); neg = i.startswith('-'); i = i.lstrip('-')
    if len(i) > 3:
        head, tail = i[:-3], i[-3:]; parts = []
        while len(head) > 2: parts.insert(0, head[-2:]); head = head[:-2]
        if head: parts.insert(0, head)
        i = ','.join(parts + [tail])
    return ('-' if neg else '') + i + ('.' + f if dec else '')

def write(name, rows, delim=','):
    buf = io.StringIO(); w = csv.writer(buf, delimiter=delim, lineterminator='\n'); [w.writerow(r) for r in rows]
    open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='').write(buf.getvalue())

SETS = [
 dict(id='set1', title='Sharma Kirana & General Stores', blurb='Retail shop · standard layout', seed=11, open=240000, chq0=3, pchq0=100210, n_sales=12, n_purch=8, lo=8000, hi=60000, rent=25000, salary=48000,
      landlord='Landlord - Shop premises', utility='Electricity bill (JBVNL)',
      customers=['Hotel Anand', 'Gupta Caterers', 'DPS Canteen', 'Ravi Sweets', 'Mohan Tea Stall'], suppliers=['Bharat Wholesale', 'Metro Traders', 'Hind Distributors'],
      expenses=[], inject=dict(mismatch=2, duplicate=-1),
      bank_only=[('charge', 30, 'SMS & service charges incl GST', 354), ('interest', 30, 'Interest credited on savings account', 1284)],
      transit=[('Fresh Dairy Supplies', 29, 'payment', 12400)], layout='canonical', dates='iso'),
 dict(id='set2', title='Mithila Medical Hall', blurb='Pharmacy · Receipt / Payment columns', seed=22, open=185000, chq0=40, pchq0=204110, n_sales=11, n_purch=9, lo=6000, hi=45000, rent=18000, salary=36000,
      landlord='Landlord - Medical Hall', utility='Electricity bill (JBVNL)',
      customers=['Sadar Hospital', 'Dr. Verma Clinic', 'Anand Nursing Home', 'Care Diagnostics'], suppliers=['Medico Distributors', 'Sun Pharma Agency', 'Cipla Stockist'],
      expenses=[], inject=dict(mismatch=0, dishonour=1),
      bank_only=[('ecs', 10, 'ECS DR - LIC insurance premium', 9800)],
      transit=[('Medico Distributors', 28, 'payment', 21500), ('Dr. Verma Clinic', 29, 'receipt', 14500)], layout='split', dates='dmy'),
 dict(id='set3', title='Ranchi Auto Parts', blurb='Auto spares · Dr/Cr column, signed bank amounts', seed=33, open=310000, chq0=90, pchq0=305220, n_sales=13, n_purch=8, lo=10000, hi=75000, rent=30000, salary=52000,
      landlord='Landlord - Godown', utility='Electricity bill (JBVNL)',
      customers=['Birsa Motors', 'Shiv Garage', 'Tata Workshop Doranda', 'Kisan Transport'], suppliers=['Bosch Agency', 'Exide Batteries Dist.', 'Gabriel Dealer'],
      expenses=[], inject=dict(duplicate=7),
      bank_only=[('charge', 30, 'Account maintenance charges incl GST', 590), ('direct', 18, 'NEFT CR - Shiv Garage (direct deposit)', 18500)],
      transit=[('Birsa Motors', 30, 'receipt', 26500)], layout='signed', dates='iso'),
 dict(id='set4', title='Doranda Stationers', blurb='Stationery & books · bank statement with header lines', seed=44, open=150000, chq0=120, pchq0=406330, n_sales=11, n_purch=8, lo=5000, hi=40000, rent=14000, salary=30000,
      landlord='Landlord - Shop', utility='Electricity bill (JBVNL)',
      customers=['DPS Doranda', 'Tagore Hill Coaching', 'Bright Future Academy', 'Ranchi Public School'], suppliers=['Navneet Publications', 'Camlin Agency', 'Classmate Distributor'],
      expenses=[], inject=dict(mismatch=2, dishonour=0),
      bank_only=[('ecs', 7, 'ECS DR - Term loan EMI', 11200), ('interest', 30, 'Interest allowed on balance', 905)],
      transit=[('Navneet Publications', 27, 'payment', 17800)], layout='preamble', dates='dmony'),
 dict(id='set5', title='Jharkhand Agro Traders', blurb='Agri inputs · semicolon file, Dr/Cr bank statement', seed=55, open=420000, chq0=150, pchq0=507440, n_sales=12, n_purch=9, lo=12000, hi=90000, rent=22000, salary=45000,
      landlord='Landlord - Warehouse', utility='Electricity bill (JBVNL)',
      customers=['Kisan Mandi Buyers', 'Gram Sewa Coop', 'Santhal Seeds Depot', 'Hazaribagh Fertilisers'], suppliers=['IFFCO Distributor', 'State Seeds Corp.', 'Agro Chem Traders'],
      expenses=[], inject=dict(mismatch=0, duplicate=5),
      bank_only=[('direct', 20, 'NEFT CR - Gram Sewa Coop (direct deposit)', 32000)],
      transit=[('IFFCO Distributor', 28, 'payment', 38000), ('Kisan Mandi Buyers', 30, 'receipt', 24500)], layout='typed', dates='dmy'),
]

def emit(s):
    cb, bank = build(s); ds = s['dates']; i = s['id']
    nm = lambda r: ('%s - %s' % (r['cat'], r['party'])) if r['cat'] in ('Sales', 'Purchases') else ('%s - %s' % (r['cat'], r['party']))
    lay = s['layout']
    if lay == 'canonical':
        write(i + '_cashbook.csv', [['date', 'particulars', 'ref', 'type', 'amount', 'category', 'balance']] + [[fmt_date(x['d'], ds), nm(x), x['ref'], x['typ'], '%.2f' % x['amt'], x['cat'], '%.2f' % x['bal']] for x in cb])
        write(i + '_passbook.csv', [['date', 'description', 'ref', 'type', 'amount', 'balance']] + [[fmt_date(x['d'], ds), x['desc'], x['ref'], x['typ'], '%.2f' % x['amt'], '%.2f' % x['bal']] for x in bank])
    elif lay == 'split':
        write(i + '_cashbook.csv', [['Date', 'Particulars', 'Cheque No', 'Receipt', 'Payment', 'Balance']] + [[fmt_date(x['d'], ds), nm(x), x['ref'], '%.2f' % x['amt'] if x['typ'] == 'receipt' else '', '%.2f' % x['amt'] if x['typ'] == 'payment' else '', '%.2f' % x['bal']] for x in cb])
        write(i + '_passbook.csv', [['Txn Date', 'Narration', 'Chq/Ref No', 'Withdrawal', 'Deposit', 'Balance']] + [[fmt_date(x['d'], ds), x['desc'], x['ref'], indian(x['amt']) if x['typ'] == 'withdrawal' else '', indian(x['amt']) if x['typ'] == 'deposit' else '', indian(x['bal'])] for x in bank])
    elif lay == 'signed':
        write(i + '_cashbook.csv', [['Date', 'Narration', 'Ref No', 'Dr/Cr', 'Amount', 'Balance']] + [[fmt_date(x['d'], ds), nm(x), x['ref'], 'Dr' if x['typ'] == 'receipt' else 'Cr', '%.2f' % x['amt'], '%.2f' % x['bal']] for x in cb])
        write(i + '_passbook.csv', [['Date', 'Description', 'Ref', 'Amount', 'Balance']] + [[fmt_date(x['d'], ds), x['desc'], x['ref'], ('%.2f' % x['amt']) if x['typ'] == 'deposit' else ('-%.2f' % x['amt']), '%.2f' % x['bal']] for x in bank])
    elif lay == 'preamble':
        write(i + '_cashbook.csv', [['Date', 'Particulars', 'Ref', 'Receipts', 'Payments', 'Balance']] + [[fmt_date(x['d'], ds), nm(x), x['ref'], '%.2f' % x['amt'] if x['typ'] == 'receipt' else '', '%.2f' % x['amt'] if x['typ'] == 'payment' else '', '%.2f' % x['bal']] for x in cb])
        pre = [['State Bank of India - Doranda Branch'], ['Account Name: ' + s['title']], ['Account No: XXXXXX4821'], ['Statement period: 01-Nov-2026 to 30-Nov-2026'], []]
        tin = sum(x['amt'] for x in bank if x['typ'] == 'deposit'); tout = sum(x['amt'] for x in bank if x['typ'] == 'withdrawal')
        write(i + '_passbook.csv', pre + [['Date', 'Details', 'Ref No', 'Debit', 'Credit', 'Balance']] + [[fmt_date(x['d'], ds), x['desc'], x['ref'], '%.2f' % x['amt'] if x['typ'] == 'withdrawal' else '', '%.2f' % x['amt'] if x['typ'] == 'deposit' else '', '%.2f' % x['bal']] for x in bank] + [['Total', '', '', '%.2f' % tout, '%.2f' % tin, '']])
    elif lay == 'typed':
        write(i + '_cashbook.csv', [['Date', 'Particulars', 'Ref', 'Receipts', 'Payments', 'Balance']] + [[fmt_date(x['d'], ds), nm(x), x['ref'], '%.2f' % x['amt'] if x['typ'] == 'receipt' else '', '%.2f' % x['amt'] if x['typ'] == 'payment' else '', '%.2f' % x['bal']] for x in cb], delim=';')
        write(i + '_passbook.csv', [['Date', 'Particulars', 'Chq No', 'Amount', 'Dr/Cr', 'Balance']] + [[fmt_date(x['d'], ds), x['desc'], x['ref'], '%.2f' % x['amt'], 'CR' if x['typ'] == 'deposit' else 'DR', '%.2f' % x['bal']] for x in bank])

meta = []
for s in SETS:
    emit(s)
    planted = [k for k in ('mismatch', 'duplicate', 'dishonour') if s['inject'].get(k) is not None]
    n_bank = len(s.get('bank_only', [])); n_tr = len(s.get('transit', []))
    meta.append(dict(id=s['id'], title=s['title'], blurb=s['blurb'], differences=len(planted) + n_bank + n_tr, actions=len(planted) + n_bank, transit=n_tr))
json.dump(meta, open(os.path.join(OUT, 'sets.json'), 'w'), indent=1)
print(json.dumps(meta, indent=1))
