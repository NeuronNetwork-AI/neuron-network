import type { ConnectedWallet } from "../wallet/wallet.ts";
import { encode } from "./base58.ts";
import { stoppedAt } from "./removalFailure.ts";
import { said } from "./told.ts";
import type { Tell } from "./told.ts";

export type Sender = {
  readonly name: string;
  readonly send: NonNullable<ConnectedWallet["send"]>;
};

export type Sending = {
  readonly signatures: readonly string[];
  readonly stopped: string | null;
};

export async function signAndSend(
  sender: Sender,
  transactions: readonly Uint8Array[],
  tell: Tell,
): Promise<Sending> {
  const { length } = transactions;
  const signatures: string[] = [];
  for (const [index, transaction] of transactions.entries()) {
    const which = `transaction ${index + 1} of ${length}`;
    tell(said(`Approve ${length > 1 ? which : "it"} in ${sender.name}.`));
    try {
      const sent = await sender.send(transaction, { preflightCommitment: "confirmed" });
      signatures.push(encode(sent));
    } catch (error) {
      if (index === 0) throw error;
      return { signatures, stopped: stoppedAt(which, error) };
    }
  }
  return { signatures, stopped: null };
}
