import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const BROADCAST = "https://api.whatsonchain.com/v1/bsv/main/tx/raw";

export function buildOpReturnTx(bsv, wif, utxos, payload) {
  const key = new bsv.PrivKey().fromWif(wif);
  const pair = new bsv.KeyPair().fromPrivKey(key);
  const address = new bsv.Address().fromPubKey(pair.pubKey);
  const txb = new bsv.TxBuilder();
  txb.setFeePerKbNum(1000);
  txb.setChangeAddress(address);
  for (const utxo of utxos) {
    const txOut = bsv.TxOut.fromProperties(
      new bsv.Bn(utxo.value),
      address.toTxOutScript(),
    );
    txb.inputFromPubKeyHash(
      Buffer.from(utxo.tx_hash, "hex").reverse(), // wire byte order, not the displayed txid
      utxo.tx_pos,
      txOut,
      pair.pubKey,
    );
  }
  txb.outputToScript(new bsv.Bn(0), bsv.Script.fromSafeData(Buffer.from(payload)));
  txb.build();
  txb.signWithKeyPairs([pair]);
  return txb.tx.toBw().toBuffer().toString("hex");
}

export async function broadcastHash(hash) {
  const wif = process.env.BSV_WIF;
  if (!wif) return "";
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("hash must be 64 hex characters");
  const bsv = require("bsv");
  const key = new bsv.PrivKey().fromWif(wif);
  const address = new bsv.Address()
    .fromPubKey(new bsv.KeyPair().fromPrivKey(key).pubKey)
    .toString();
  const unspent = await fetch(
    `https://api.whatsonchain.com/v1/bsv/main/address/${address}/unspent`,
  );
  if (!unspent.ok) throw new Error(`utxo lookup failed: ${unspent.status}`);
  const utxos = await unspent.json();
  if (!Array.isArray(utxos) || utxos.length === 0) throw new Error("BSV wallet has no outputs");
  const txhex = buildOpReturnTx(bsv, wif, utxos, hash);
  const sent = await fetch(BROADCAST, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ txhex }),
  });
  const body = await sent.text();
  if (!sent.ok) throw new Error(`broadcast failed: ${sent.status} ${body.slice(0, 180)}`);
  const txid = body.replaceAll('"', "").trim();
  if (!/^[0-9a-f]{64}$/i.test(txid)) throw new Error("broadcast did not return a txid");
  return txid;
}
