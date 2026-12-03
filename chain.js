export const ZERO = "0".repeat(64);

const FILL_KEYS = ["seq", "prev", "time", "kind", "ticker", "side", "pct_equity"];
const CASH_KEYS = ["seq", "prev", "time", "kind", "direction"];
const TXID_KEYS = ["seq", "prev", "time", "kind", "ref_seq"];

export function pctString(value) {
  const text = String(value).trim();
  if (!/^-?\d+\.\d{2}$/.test(text)) {
    throw new Error("pct_equity must be two decimal places");
  }
  return text;
}

export function canonical(event) {
  const kind = event.kind;
  const base = {
    seq: event.seq,
    prev: event.prev,
    time: event.time,
    kind,
  };
  let body;
  if (kind === "fill") {
    body = {
      ...base,
      ticker: event.ticker,
      side: event.side,
      pct_equity: event.pct_equity,
    };
    return stringify(body, FILL_KEYS);
  }
  if (kind === "cash") {
    body = { ...base, direction: event.direction };
    return stringify(body, CASH_KEYS);
  }
  if (kind === "txid") {
    body = { ...base, ref_seq: event.ref_seq };
    return stringify(body, TXID_KEYS);
  }
  throw new Error("unknown kind");
}

function stringify(body, keys) {
  const out = {};
  for (const key of keys) out[key] = body[key];
  return JSON.stringify(out);
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function parseLog(text) {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line, index) => {
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        throw new Error(`line ${index + 1} is not JSON`);
      }
      if (!row || typeof row.event !== "object") throw new Error(`line ${index + 1} has no event`);
      return row;
    });
}

export async function checkLog(text) {
  const rows = parseLog(text);
  const errors = [];
  let prev = ZERO;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const event = row.event;
    const where = `seq ${event.seq ?? i + 1}`;
    if (event.prev !== prev) errors.push(`${where}: prev does not match the previous hash`);
    const hash = await sha256Hex(canonical(event));
    if (row.hash !== hash) errors.push(`${where}: hash does not match the event bytes`);
    if (event.seq !== i + 1) errors.push(`${where}: seq is not ${i + 1}`);
    prev = row.hash;
  }
  return { ok: errors.length === 0, errors, count: rows.length };
}

export async function nextLine(logText, event, txid = "") {
  const rows = logText.trim() === "" ? [] : parseLog(logText);
  const seq = rows.length + 1;
  const prev = rows.length === 0 ? ZERO : rows[rows.length - 1].hash;
  const full = { ...event, seq, prev };
  const bytes = canonical(full);
  const hash = await sha256Hex(bytes);
  return { event: JSON.parse(bytes), hash, txid: txid || "" };
}

export function lineJson(row) {
  return JSON.stringify({ event: row.event, hash: row.hash, txid: row.txid || "" });
}
