import { LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import type { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";

const LOW_LAMPORTS = 0.1 * LAMPORTS_PER_SOL;
const TOP_UP_LAMPORTS = LAMPORTS_PER_SOL;
const RESEND_MS = 30_000;

type Payer = {
  payer: { publicKey: PublicKey };
  connection: Pick<Connection, "getBalance">;
  sendAll: (builders: (() => [TransactionInstruction[]])[], what: string, options: { resendMs: number }) => Promise<unknown>;
};

export async function fundAuthority(story: Payer, authority: PublicKey | null): Promise<number> {
  const { publicKey } = story.payer;
  if (!authority || authority.equals(publicKey)) return 0;
  if ((await story.connection.getBalance(authority, "processed")) >= LOW_LAMPORTS) return 0;
  const transfer = SystemProgram.transfer({ fromPubkey: publicKey, toPubkey: authority, lamports: TOP_UP_LAMPORTS });
  await story.sendAll([() => [[transfer]]], "fund the key that adds models", { resendMs: RESEND_MS });
  return TOP_UP_LAMPORTS;
}
