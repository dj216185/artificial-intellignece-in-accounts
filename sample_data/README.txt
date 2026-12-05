Sample CSVs for the Entries tab (or Setup > Upload my files).
Upload the *_cashbook.csv and the matching *_passbook.csv together.
Set the opening balance (same for both) in the Entries tab:
  demo_12_months      570000   - 12 months, all kinds of mistakes planted
  messy_6_months      570000   - 6 months, different random data
  clean_no_mistakes   570000   - 6 months, everything matches (expect 100%)
  tiny_3_months       180000   - 3 months, small business

NEW: sample_data/sets/ has 5 ready-made pairs (set1 ... set5), each with only 4-5 differences planted
(amount typo, duplicate, bounced cheque, bank charges / interest / ECS not in the cash book, cheques in transit).
Each pair uses a different file layout on purpose, so the AI column recognition has something to do.
They are also built into the app: pick one on the first screen. Regenerate with:  python3 scripts/make-sets.py
