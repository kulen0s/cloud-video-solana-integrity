import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import bs58 from "bs58";

export const connection = new Connection("https://api.devnet.solana.com", "confirmed");

export const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
);

export function getProvider() {
  if ("solana" in window && window.solana?.isPhantom) return window.solana;
  throw new Error("Phantom nije instaliran ili nije aktivan.");
}

export async function connectWallet() {
  const provider = getProvider();
  const res = await provider.connect();
  return res.publicKey.toString();
}

export async function writeHashMemo({ videoId, sha256 }) {
  const provider = getProvider();

  const payload = JSON.stringify({ videoId, sha256, ts: Date.now() });
  const data = new TextEncoder().encode(payload);

  const ix = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [],
    data,
  });

  const tx = new Transaction().add(ix);
  tx.feePayer = provider.publicKey;

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;

  const signed = await provider.signTransaction(tx);
  const sig = await connection.sendRawTransaction(signed.serialize());
  await connection.confirmTransaction(sig, "confirmed");
  return sig;
}

export async function readHashMemo(signature) {
  const tx = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });

  if (!tx) throw new Error("Transakcija nije pronađena (još nije confirmed?).");

  const msg = tx.transaction.message;
  const keys = msg.accountKeys;

  const keyToString = (k) => {
    if (typeof k === "string") return k;
    if (k?.pubkey) return typeof k.pubkey === "string" ? k.pubkey : k.pubkey.toString();
    return k?.toString?.() ?? "";
  };

  const memoIx = msg.instructions.find((ix) => {
    const programId = keyToString(keys[ix.programIdIndex]);
    return programId === MEMO_PROGRAM_ID.toString();
  });

  if (!memoIx) throw new Error("Memo instruction nije pronađen u transakciji.");

  const bytes = bs58.decode(memoIx.data);
  const text = new TextDecoder().decode(bytes);

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Memo payload nije validan JSON.");
  }

  return parsed; // { videoId, sha256, ts }
}
