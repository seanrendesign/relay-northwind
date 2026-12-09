# Query log (sample)

queries-30d.sample.jsonl is what production ran against checkout's database in the 30 days to 2026-11-30, sampled,
one query a line. It is made up for Relay's demo runs. Relay reads it before a migration that drops or renames a table,
to see whether anything still reads that table.
