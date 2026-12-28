import { Transaction } from "@solana/web3.js";
import type { Connection, Signer, TransactionInstruction } from "@solana/web3.js";

export type TransactionBuilder = (blockhash: string) => readonly [instructions: TransactionInstruction[], signers?: Signer[]];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const TRANSIENT = /fetch failed|ECONNRESET|429|too many requests|blockhash not found|timed out|503|502/i;

export class Sender {
  readonly connection: Connection;
  readonly payer: Signer;
  readonly pollMs: number;
  readonly timeoutMs: number;

  constructor(connection: Connection, payer: Signer, { pollMs = 400, timeoutMs = 120_000 }: { pollMs?: number; timeoutMs?: number } = {}) {
    this.connection = connection;
    this.payer = payer;
    this.pollMs = pollMs;
    this.timeoutMs = timeoutMs;
  }

  async sendAll(builders: readonly TransactionBuilder[], what: string): Promise<string[]> {
    const sigs: string[] = [];
    for (const build of builders) sigs.push(await this.sendOne(build, what));
    return sigs;
  }

  async sendOne(build: TransactionBuilder, what: string): Promise<string> {
    const deadline = Date.now() + this.timeoutMs;
    let sig: string | null = null;
    for (let last: unknown = null; sig === null; await sleep(this.pollMs)) {
      if (Date.now() > deadline) throw last || new Error(`${what}: the transaction was not accepted in time`);
      try {
        const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
        const [ixs, cosigners] = build(blockhash);
        const tx = new Transaction({ feePayer: this.payer.publicKey, recentBlockhash: blockhash }).add(...ixs);
        tx.sign(this.payer, ...(cosigners || []));
        sig = await this.connection.sendRawTransaction(tx.serialize());
      } catch (e) {
        if (!TRANSIENT.test(String(e && (e as Error).message))) throw e;
        last = e;
      }
    }
    while (Date.now() < deadline) {
      let status = null;
      try {
        status = (await this.connection.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
      } catch (_) {}
      if (status && status.err) throw new Error(`${what}: ${sig} failed: ${JSON.stringify(status.err)}`);
      if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) return sig;
      await sleep(this.pollMs);
    }
    throw new Error(`${what}: ${sig} did not land in time`);
  }
}
