# proofofbook

Public fill log for proofofbook.com. Percentages only. No broker keys in this repo.

`log.jsonl` is one JSON object per line. The hashed bytes are `seq`, `prev`, `time`, `kind`, and the kind's own fields, in that order. `prev` is the previous line's SHA-256. The first `prev` is 64 zeros. `txid` and `ref` sit beside those bytes and are not hashed.

`book.json` is the current weights, open-position P&L percent, and return. Alpaca's `unrealized_plpc` is a fraction; the page shows it as a percent. The file is rewritten as prices move. It is not part of the chain.

The page checks the chain in the browser. `npm test` checks the same rule.

`script/poll.js` reads a new Alpaca key, appends fills and cash movements, and writes `book.json`. With `BSV_WIF` set it also broadcasts each new hash as a Bitcoin SV `OP_RETURN`. A missed seal still commits the line with an empty `txid`. No OpenTimestamps and no Bitcoin (BTC).

GitHub Action `.github/workflows/log.yml` runs the poll every 5 minutes on weekdays. The first run records the time and does not backfill older fills. Until these secrets exist, it changes nothing:

- `APCA_API_KEY_ID` and `APCA_API_SECRET_KEY`, a new key for this account
- `APCA_API_BASE_URL`, if the account is not paper
- `BSV_WIF`, a funded Bitcoin SV key used only here
- `PROOF_BASELINE_EQUITY`, the dollar equity when the deposit lands, so the page can show a return percent without publishing the dollar amount
