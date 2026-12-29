import { isBase58 } from "../../bytes/base58.ts";
import { logEvents } from "../decode/logEvents.ts";
import type { AttributedEvent } from "../decode/logEvents.ts";
import { DEVNET, networkName } from "../network/endpoint.ts";
import { liveNow, promptOf } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { MAX_TX_VERSION } from "../rpc/client.ts";
import { parseTransaction } from "../rpc/parseTransaction.ts";
import { readable } from "../rpc/unreadable.ts";
import { chatQuestion } from "../story/chat.ts";
import { accountRows, balanceChange, configRows } from "../words/transactionDetails.ts";
import type { AccountRow, VersionRow } from "../words/transactionDetails.ts";
import { transactionSentence } from "../words/transactionSentence.ts";
import type { Sentence } from "../words/parts.ts";
import { transactionContext } from "./transactionContext.ts";
import type { TransactionContext } from "./transactionContext.ts";
import { whatWasAsked } from "./transactionExtras.ts";
import type { Asked } from "./transactionExtras.ts";

export type TransactionReport = TransactionContext &
  Asked & {
    readonly signature: string;
    readonly sentence: Sentence;
    readonly events: readonly AttributedEvent[];
    readonly accounts: readonly AccountRow[];
    readonly settings: readonly VersionRow[];
  };

async function fetchTransaction(reading: Reading, signature: string) {
  if (!isBase58(signature) || signature.length > 100) {
    throw new Error("That isn't a valid transaction signature.");
  }
  const options = {
    encoding: "json",
    maxSupportedTransactionVersion: MAX_TX_VERSION,
    commitment: "confirmed",
  };
  const result = await reading.rpc.call("getTransaction", [signature, options]);
  if (!result) {
    const network = networkName(reading.endpoint, reading.liveEndpoint);
    throw new Error(
      `This transaction isn't on ${network}. It may be on the other network, too old for this RPC to keep, or not landed yet.`,
    );
  }
  return readable(parseTransaction(result), "transaction");
}

function returnedLamports({ transaction, keys, instruction }: TransactionContext): number {
  const to = instruction?.accounts[2]?.key;
  if (to === undefined) return 0;
  const index = keys.keys.indexOf(to);
  const change = index < 0 ? 0 : balanceChange(transaction, index);
  return change + (to === keys.keys[0] ? transaction.meta.fee : 0);
}

function sentenceOf(reading: Reading, context: TransactionContext, asked: Asked): Sentence {
  const bySigner = liveNow(reading)?.bySigner ?? new Map();
  return transactionSentence({
    instruction: context.instruction,
    topLevel: context.top.map((each) => each.instruction),
    said: context.said,
    failed: context.transaction.meta.failure !== undefined,
    speaker: context.speaker,
    turn: context.turn,
    question: chatQuestion(asked.words),
    answerSlot: asked.answer?.slot,
    returned: returnedLamports(context),
    attestedBy: context.signers.filter((key) => context.attested.has(key)),
    voiceNames: new Map([...bySigner].map(([key, member]) => [key, member.name])),
    onDevnet: reading.endpoint === DEVNET,
    directory: reading.known.directory,
    promptOf: promptOf(reading),
  });
}

function eventsOf(reading: Reading, { transaction, top }: TransactionContext): AttributedEvent[] {
  const { programs } = reading.known;
  const emitted = top.flatMap(({ inner }) =>
    inner.flatMap(({ programId, event }) =>
      event ? [{ ...event, program: programs.get(programId)?.label ?? "" }] : [],
    ),
  );
  return [...emitted, ...logEvents(transaction.meta.logs, programs)];
}

export async function readTransaction(
  reading: Reading,
  signature: string,
): Promise<TransactionReport> {
  const transaction = await fetchTransaction(reading, signature);
  const context = transactionContext(reading, signature, transaction);
  const asked = await whatWasAsked(reading, context);
  reading.check();
  return {
    ...context,
    ...asked,
    signature,
    sentence: sentenceOf(reading, context, asked),
    events: eventsOf(reading, context),
    accounts: accountRows(transaction, context.keys, context.attested),
    settings: configRows(transaction),
  };
}
