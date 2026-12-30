import type { Server } from "../server/Server.ts";
import type { WalletSession } from "../wallet/WalletSession.ts";
import { readBlockhash } from "./checkupServer.ts";
import { removalFailure } from "./removalFailure.ts";
import type { Delegate } from "./report.ts";
import { requireAsChosen } from "./requireAsChosen.ts";
import { PER_TRANSACTION, revokeTransactions } from "./revoke.ts";
import { signAndSend } from "./signAndSend.ts";
import type { Sender } from "./signAndSend.ts";
import { said } from "./told.ts";
import type { Tell, Told } from "./told.ts";
import { waitUntilRemoved } from "./waitUntilRemoved.ts";
import { walletFor } from "./walletFor.ts";
import { plural } from "./words.ts";

export type RemovalAsked = {
  readonly owner: string;
  readonly chosen: readonly Delegate[];
  readonly server: Server;
  readonly wallet: WalletSession;
  readonly tell: Tell;
};

export type Removal = {
  readonly gone: ReadonlySet<string>;
  readonly told: Told;
};

async function senderFor({ wallet, owner, tell }: RemovalAsked): Promise<Sender | null> {
  const found = await walletFor(wallet, owner, tell);
  if (!found) return null;
  const { name, send } = found;
  if (send) return { name, send };
  const advice = "Open this page in Phantom or Solflare and try again.";
  tell(said(`${name} can't send a transaction from a web page. ${advice}`));
  return null;
}

async function transactionsFor({ owner, chosen, server, tell }: RemovalAsked) {
  tell(said("Getting the transaction ready…"));
  const blockhash = await readBlockhash(server);
  const transactions = revokeTransactions(owner, chosen, blockhash);
  requireAsChosen(transactions, owner, chosen);
  return transactions;
}

function outcome(wanted: number, done: number, stopped: string | null): string {
  if (done === wanted) return `Done. ${plural(done, "permission", "permissions")} removed.`;
  return `Solana shows ${done} of ${wanted} removed so far. ${stopped ?? "Check again in a minute."}`;
}

async function attempt(asked: RemovalAsked): Promise<Removal | null> {
  const { owner, chosen, server, tell } = asked;
  const sender = await senderFor(asked);
  if (!sender) return null;
  const transactions = await transactionsFor(asked);
  const { signatures, stopped } = await signAndSend(sender, transactions, tell);
  tell(said("Sent. Waiting for Solana to show it…"));
  const sent = chosen.slice(0, signatures.length * PER_TRANSACTION);
  const accounts = sent.map(({ account }) => account);
  const gone = await waitUntilRemoved(server, owner, accounts);
  const done = accounts.filter((account) => gone.has(account)).length;
  const text = outcome(chosen.length, done, stopped);
  return { gone, told: { kind: "sent", text, signatures } };
}

export async function removeApprovals(asked: RemovalAsked): Promise<Removal | null> {
  try {
    return await attempt(asked);
  } catch (error) {
    asked.tell(said(removalFailure(error)));
    return null;
  }
}
