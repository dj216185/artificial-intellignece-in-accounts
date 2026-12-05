# Manual test sets: answer key

Six cash book + pass book pairs for November 2026. Upload both files of a set, then compare the app with this key.
Keep this file away from the person testing until they have their answer.

| Set | Business | Level | Cash book balance | Pass book balance | Differences |
|---|---|---|---|---|---|
| 1 | Birsa Sports Store | Correct, no differences | ₹1,43,000.00 | ₹1,43,000.00 | 0 |
| 2 | Mahesh General Store | Easy | ₹3,00,400.00 | ₹3,20,244.00 | 3 |
| 3 | Shree Ram Book House | Medium | ₹57,400.00 | ₹44,620.00 | 4 |
| 4 | Ranchi Auto Spares | Medium | ₹4,37,700.00 | ₹3,63,900.00 | 4 |
| 5 | Kosi Construction Supplies | Hard, overdraft | ₹65,400.00 (overdraft) | ₹65,740.00 (overdraft) | 5 |
| 6 | Jharkhand Agro Traders | Hardest | ₹5,85,200.00 | ₹4,95,960.00 | 6 |

## Set 1: Birsa Sports Store (correct, no differences)

**Files:** `set1_correct_cashbook.csv` and `set1_correct_passbook.csv`

**Noise in the files:** None. Clean files. Every entry appears in both books; cheques simply reach the bank 1 to 3 days later.

Opening balance (both books): ₹1,50,000.00

**Expected result:** the two books agree completely. Every entry should match, there should be nothing to fix, and the statement should show no reconciling items.

Balance as per cash book = balance as per pass book = ₹1,43,000.00.

## Set 2: Mahesh General Store (easy)

**Files:** `set2_noisy_bank_cashbook.csv` and `set2_noisy_bank_passbook.csv`

**Noise in the files:** Bank-statement header lines at the top, Total and End-of-statement lines at the bottom, Indian commas (1,25,000.00), two date columns, dd/mm/yy dates.

Opening balance (both books): ₹2,40,000.00

**Expected Bank Reconciliation Statement** (starting from the cash book):

| Particulars | Add (₹) | Less (₹) |
|---|---:|---:|
| Balance as per cash book | ₹3,00,400.00 |  |
| Cheque issued, not yet presented: Amul Agency cheque 51238 dated 28 Nov | ₹18,500.00 |  |
| Debited by bank, not in cash book: SMS ALERT CHGS + GST |  | ₹118.00 |
| Credited by bank, not in cash book: INT PD ON SB A/C | ₹1,462.00 |  |
| **Balance as per pass book** | **₹3,20,244.00** |  |

## Set 3: Shree Ram Book House (medium)

**Files:** `set3_textbook_cashbook.csv` and `set3_textbook_passbook.csv`

**Noise in the files:** School-textbook layout: two-sided cash book (Dr receipts | Cr payments in one row), To/By wording, Balance b/d and c/d rows, dates written as "Nov 1" then only the day. Pass book uses To/By too.

Opening balance (both books): ₹60,000.00

**Expected Bank Reconciliation Statement** (starting from the cash book):

| Particulars | Add (₹) | Less (₹) |
|---|---:|---:|
| Balance as per cash book | ₹57,400.00 |  |
| Cheque dishonoured (bounced): Pooja cheque  returned unpaid by bank |  | ₹6,500.00 |
| Cheque deposited, not yet cleared: Deepak cheque 449209 dated 29 Nov |  | ₹6,800.00 |
| Credited by bank, not in cash book: By Interest allowed | ₹720.00 |  |
| Debited by bank, not in cash book: To Bank charges |  | ₹200.00 |
| **Balance as per pass book** | **₹44,620.00** |  |

## Set 4: Ranchi Auto Spares (medium)

**Files:** `set4_drcr_semicolon_cashbook.csv` and `set4_drcr_semicolon_passbook.csv`

**Noise in the files:** Cash book is semicolon-separated with a Dr/Cr column and ₹ signs; pass book has one signed Amount column (minus = withdrawal) and dates like 05-Nov-2026.

Opening balance (both books): ₹3,20,000.00

**Expected Bank Reconciliation Statement** (starting from the cash book):

| Particulars | Add (₹) | Less (₹) |
|---|---:|---:|
| Balance as per cash book | ₹4,37,700.00 |  |
| Amount error in cash book (digits swapped): Doranda Transport cheque UTR149255905: written 48,900.00, bank paid 49,800.00 | ₹900.00 |  |
| Duplicate entry in cash book: Doranda Transport 91,500.00 entered twice |  | ₹91,500.00 |
| Cheque issued, not yet presented: Castrol Dealer cheque 880208 dated 27 Nov | ₹24,600.00 |  |
| Debited by bank, not in cash book: ECS DR LIC PREMIUM 1126 |  | ₹7,800.00 |
| **Balance as per pass book** | **₹3,63,900.00** |  |

## Set 5: Kosi Construction Supplies (hard, overdraft)

**Files:** `set5_overdraft_cashbook.csv` and `set5_overdraft_passbook.csv`

**Noise in the files:** Overdraft account: the bank balance is shown as "85,000.00 Dr", the cash book shows negative balances in brackets (85,000.00). Opening balance is written as a row.

Opening balance (both books): ₹85,000.00 (overdraft)

**Expected Bank Reconciliation Statement** (starting from the cash book):

| Particulars | Add (₹) | Less (₹) |
|---|---:|---:|
| Balance as per cash book |  | ₹65,400.00 (overdraft) |
| Cheque issued, not yet presented: Asian Paints Depot cheque 610408 dated 28 Nov | ₹15,200.00 |  |
| Cheque deposited, not yet cleared: Bokaro Cement Works cheque 429940 dated 30 Nov |  | ₹9,800.00 |
| Debited by bank, not in cash book: INTEREST ON OVERDRAFT NOV |  | ₹1,240.00 |
| Debited by bank, not in cash book: ECS DR TERM LOAN EMI |  | ₹12,500.00 |
| Credited by bank, not in cash book: NEFT CR - DIRECT DEPOSIT JAMSHEDPUR BUILDERS | ₹8,000.00 |  |
| **Balance as per pass book** |  | **₹65,740.00 (overdraft)** |

## Set 6: Jharkhand Agro Traders (hardest)

**Files:** `set6_messy_layout_cashbook.csv` and `set6_messy_layout_passbook.csv`

**Noise in the files:** Hardest layout: columns in an unusual order (Amount first, Date in the middle), title lines and a blank row above the header, extra Branch column, some narrations in lower case, blank lines between entries, cheque numbers written "CHQ NO 000123" in the cash book but "000123" in the bank, a comma inside a party name, and "Balance as per…" lines at the bottom.

Opening balance (both books): ₹4,10,000.00

**Expected Bank Reconciliation Statement** (starting from the cash book):

| Particulars | Add (₹) | Less (₹) |
|---|---:|---:|
| Balance as per cash book | ₹5,85,200.00 |  |
| Amount error in cash book (digits swapped): Kisan Seva Kendra cheque 373598: written 39,000.00, bank paid 30,900.00 |  | ₹8,100.00 |
| Cheque dishonoured (bounced): Kisan Seva Kendra cheque  returned unpaid by bank |  | ₹57,600.00 |
| Cheque deposited, not yet cleared: Mithila Agro cheque 437572 dated 29 Nov |  | ₹21,500.00 |
| Credited by bank, not in cash book: Dividend collected | ₹3,300.00 |  |
| Debited by bank, not in cash book: Account maintenance charges incl GST |  | ₹590.00 |
| Bank error: cheque not issued by us: Cheque 000987 debited by mistake |  | ₹4,750.00 |
| **Balance as per pass book** | **₹4,95,960.00** |  |
