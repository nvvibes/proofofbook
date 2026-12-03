import { readFile, appendFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { nextLine, pctString } from "../chain.js";
import { broadcastHash } from "./broadcast.js";

const logPath = new URL("../log.jsonl", import.meta.url);

export function eventFromArgs(args) {
  const kind = args.kind;
  const time = args.time;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(time || "")) {
    throw new Error("time must be YYYY-MM-DDTHH:MM:SSZ");
  }
  if (kind === "fill") {
    const side = args.side;
    if (side !== "buy" && side !== "sell") throw new Error("side must be buy or sell");
    return {
      kind,
      time,
      ticker: String(args.ticker || "").toUpperCase(),
      side,
      pct_equity: pctString(args.pct),
    };
  }
  if (kind === "cash") {
    if (args.direction !== "in" && args.direction !== "out") throw new Error("direction must be in or out");
    return { kind, time, direction: args.direction };
  }
  if (kind === "txid") {
    const ref = Number(args.ref);
    if (!Number.isInteger(ref) || ref < 1) throw new Error("ref must be a line number");
    return { kind, time, ref_seq: ref };
  }
  throw new Error("kind must be fill, cash, or txid");
}

export async function appendEvent(event, extra = {}) {
  const logText = await readFile(logPath, "utf8");
  const draft = await nextLine(logText, event, "");
  let txid = extra.txid || "";
  if (!txid) {
    try {
      txid = await broadcastHash(draft.hash);
    } catch (error) {
      console.error(`BSV seal skipped: ${error.message}`);
      txid = "";
    }
  }
  const row = await nextLine(logText, event, txid);
  const stored = { event: row.event, hash: row.hash, txid: row.txid };
  if (extra.ref) stored.ref = extra.ref;
  await appendFile(logPath, `${JSON.stringify(stored)}\n`);
  return stored;
}

function argsOf(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, "");
    args[key] = argv[i + 1];
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const row = await appendEvent(eventFromArgs(argsOf(process.argv.slice(2))));
  console.log(JSON.stringify(row));
}
