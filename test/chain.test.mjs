import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { ZERO, canonical, checkLog, lineJson, nextLine, pctString, sha256Hex } from "../chain.js";
import { buildOpReturnTx } from "../script/broadcast.js";
import { plPct } from "../script/poll.js";

test("first line points at 64 zeros and the next line points at it", async () => {
  const first = await nextLine("", {
    kind: "fill",
    time: "2026-12-03T15:00:00Z",
    ticker: "AAPL",
    side: "buy",
    pct_equity: pctString("1.25"),
  });
  assert.equal(first.event.prev, ZERO);
  assert.equal(first.event.seq, 1);
  const second = await nextLine(`${lineJson(first)}\n`, {
    kind: "fill",
    time: "2026-12-03T15:05:00Z",
    ticker: "MSFT",
    side: "sell",
    pct_equity: "2.00",
  });
  assert.equal(second.event.prev, first.hash);
  const report = await checkLog(`${lineJson(first)}\n${lineJson(second)}\n`);
  assert.equal(report.ok, true);
  assert.equal(report.count, 2);
});

test("a changed percent breaks the hash", async () => {
  const row = await nextLine("", {
    kind: "fill",
    time: "2026-12-03T15:00:00Z",
    ticker: "AAPL",
    side: "buy",
    pct_equity: "1.25",
  });
  row.event.pct_equity = "9.99";
  const report = await checkLog(`${lineJson(row)}\n`);
  assert.equal(report.ok, false);
});

test("the txid is not part of the hash", async () => {
  const row = await nextLine("", {
    kind: "cash",
    time: "2026-12-03T14:00:00Z",
    direction: "in",
  }, "aa".repeat(32));
  const hashed = await sha256Hex(canonical(row.event));
  assert.equal(hashed, row.hash);
  assert.equal(row.txid, "aa".repeat(32));
});

test("open-position P&L uses Alpaca's fraction as a percent", () => {
  assert.equal(plPct("0.10"), "10.00");
  assert.equal(plPct("-0.015"), "-1.50");
  assert.equal(plPct("nope"), null);
});

test("an OP_RETURN transaction carries the hash text", () => {
  const bsv = createRequire(import.meta.url)("bsv");
  const wif = new bsv.PrivKey().fromRandom().toWif();
  const hash = "ab".repeat(32);
  const hex = buildOpReturnTx(bsv, wif, [{ tx_hash: "11".repeat(32), tx_pos: 0, value: 20000 }], hash);
  assert.equal(hex.includes(Buffer.from(hash).toString("hex")), true);
});
