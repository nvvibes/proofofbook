import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseLog } from "../chain.js";
import { appendEvent } from "./append.js";

const root = new URL("../", import.meta.url);
const logPath = new URL("log.jsonl", root);
const bookPath = new URL("book.json", root);

function baseUrl() {
  return (process.env.APCA_API_BASE_URL || "https://paper-api.alpaca.markets").replace(/\/$/, "");
}

function headers() {
  return {
    "APCA-API-KEY-ID": process.env.APCA_API_KEY_ID,
    "APCA-API-SECRET-KEY": process.env.APCA_API_SECRET_KEY,
  };
}

async function alpaca(path) {
  const response = await fetch(`${baseUrl()}${path}`, { headers: headers() });
  if (!response.ok) throw new Error(`Alpaca ${path} returned ${response.status}`);
  return response.json();
}

function twoDecimals(part, whole) {
  return ((Number(part) / Number(whole)) * 100).toFixed(2);
}

export function plPct(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return (value * 100).toFixed(2);
}

function stamp(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00Z`;
  return `${value.slice(0, 19)}Z`;
}

async function refsInLog() {
  const text = await readFile(logPath, "utf8");
  if (text.trim() === "") return new Set();
  return new Set(parseLog(text).map((row) => row.ref).filter(Boolean));
}

async function publishFills(equity, since) {
  const seen = await refsInLog();
  let token = "";
  const fresh = [];
  do {
    const query = token ? `?page_token=${encodeURIComponent(token)}` : "";
    const response = await fetch(`${baseUrl()}/v2/account/activities/FILL${query}`, { headers: headers() });
    if (!response.ok) throw new Error(`Alpaca fills returned ${response.status}`);
    fresh.push(...await response.json());
    token = response.headers.get("x-next-page-token") || "";
  } while (token);

  fresh.sort((a, b) => a.transaction_time.localeCompare(b.transaction_time));
  for (const fill of fresh) {
    if (seen.has(fill.id) || fill.transaction_time <= since) continue;
    const event = {
      kind: "fill",
      time: stamp(fill.transaction_time),
      ticker: fill.symbol,
      side: fill.side,
      pct_equity: twoDecimals(Number(fill.price) * Number(fill.qty), equity),
    };
    const row = await appendEvent(event, { ref: fill.id });
    seen.add(fill.id);
    console.log(`appended ${row.event.seq} ${event.ticker} ${event.side}`);
  }
}

async function publishCash(since) {
  const response = await fetch(`${baseUrl()}/v2/account/activities?activity_types=CSD,CSW`, {
    headers: headers(),
  });
  if (!response.ok) {
    console.error(`Cash activities returned ${response.status}`);
    return;
  }
  const seen = await refsInLog();
  const rows = await response.json();
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const activity of rows) {
    if (!activity.id || seen.has(activity.id) || String(activity.date) <= since) continue;
    const row = await appendEvent({
      kind: "cash",
      time: stamp(activity.date),
      direction: activity.activity_type === "CSW" ? "out" : "in",
    }, { ref: activity.id });
    seen.add(activity.id);
    console.log(`appended cash ${row.event.seq} ${row.event.direction}`);
  }
}

async function writeBook(account, positions, since) {
  const equity = Number(account.equity);
  const book = {
    updated: new Date().toISOString().slice(0, 19) + "Z",
    fills_after: since,
    cash_pct: equity > 0 ? twoDecimals(account.cash, equity) : null,
    positions: positions
      .map((position) => ({
        ticker: position.symbol,
        pct: equity > 0 ? twoDecimals(position.market_value, equity) : null,
        pl_pct: plPct(position.unrealized_plpc),
      }))
      .sort((a, b) => a.ticker.localeCompare(b.ticker)),
    return_pct: null,
  };
  const baseline = process.env.PROOF_BASELINE_EQUITY;
  if (baseline && equity > 0) {
    book.return_pct = (((equity / Number(baseline)) - 1) * 100).toFixed(2);
  }
  await writeFile(bookPath, `${JSON.stringify(book, null, 2)}\n`);
}

export async function poll() {
  if (!process.env.APCA_API_KEY_ID || !process.env.APCA_API_SECRET_KEY) {
    console.log("No Alpaca key set. Log left unchanged.");
    return;
  }
  const [account, positions] = await Promise.all([
    alpaca("/v2/account"),
    alpaca("/v2/positions"),
  ]);
  let since = null;
  try {
    since = JSON.parse(await readFile(bookPath, "utf8")).fills_after || null;
  } catch { /* first run */ }
  const first = !since;
  if (!since) since = new Date().toISOString();
  if (!first) {
    await publishCash(since);
    if (Number(account.equity) > 0) await publishFills(Number(account.equity), since);
    else console.log("Equity is zero. No fill lines written.");
  }
  await writeBook(account, positions, since);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await poll();
}
