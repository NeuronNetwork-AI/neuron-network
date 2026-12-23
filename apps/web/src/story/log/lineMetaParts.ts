import { shortAddress } from "../../wallet/address.ts";
import type { LineMeta } from "../state/logEntries.ts";
import { counted, plural } from "../state/numbers.ts";

export type MetaPart = {
  readonly text: string;
  readonly href: string;
};

export type MetaParts = {
  readonly lead: string;
  readonly block: MetaPart;
  readonly transactions: string;
  readonly session: MetaPart;
};

const explorer = (hash: string) => `/explorer/?network=live#/${hash}`;

function blockPart({ firstSlot, lastSlot, answerSlot }: LineMeta): MetaPart {
  if (answerSlot !== null) {
    const text = `answered in block ${counted(answerSlot)}`;
    return { text, href: explorer(`block/${answerSlot}`) };
  }
  const blocks = lastSlot - firstSlot + 1;
  return { text: `${blocks} ${plural(blocks, "block")}`, href: explorer(`block/${firstSlot}`) };
}

export function metaParts(meta: LineMeta): MetaParts {
  const { n, tokens, stepTxs, answerSlot, session } = meta;
  const named = answerSlot === null ? "session" : "conversation";
  return {
    lead: `Line ${counted(n)} · ${tokens} word pieces · `,
    block: blockPart(meta),
    transactions: ` · ${counted(stepTxs)} ${plural(stepTxs, "transaction")} · `,
    session: {
      text: `${named} ${shortAddress(session ?? "")}`,
      href: explorer(`address/${session}`),
    },
  };
}
