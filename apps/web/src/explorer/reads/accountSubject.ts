import { decodeLaneAccount } from "../decode/laneAccount.ts";
import { decodeLlmAccount } from "../decode/llmAccount.ts";
import type { LlmAccount } from "../decode/llmAccount.ts";
import { decodeNeuronAccount } from "../decode/neuronAccount.ts";
import { decodeTokenAccount } from "../decode/tokenAccount.ts";
import { networkName } from "../network/endpoint.ts";
import { LANE, SYSTEM_PROGRAM } from "../programs/labels.ts";
import { speaker } from "../live/turns.ts";
import { liveNow, onLane } from "../reading.ts";
import type { Reading } from "../reading.ts";
import type { Account } from "../rpc/parseAccount.ts";
import { parseConversation } from "../rpc/parseConversation.ts";
import type { AccountSubject } from "../words/accountSentence.ts";

async function conversationSubject(reading: Reading, address: string): Promise<AccountSubject> {
  let conversation = null;
  try {
    conversation = parseConversation(await reading.rpc.call("getConversation", [address]));
  } catch {
    conversation = null;
  }
  const isStory = onLane(reading) && address === reading.chain?.session;
  return { kind: "conversation", conversation, isStory };
}

export type Decoded = {
  readonly llm: LlmAccount | null;
  readonly isRelated: boolean;
  readonly subject: AccountSubject;
};

function modelSubject(
  reading: Reading,
  address: string,
  llm: LlmAccount | null,
): AccountSubject | null {
  if (!llm || llm.kind === "memory") return null;
  const who = llm.kind === "session" ? speaker(liveNow(reading), address) : undefined;
  return { kind: "model", account: llm, speaker: who?.name };
}

function otherSubject(reading: Reading, account: Account): AccountSubject {
  const neuron = decodeNeuronAccount(account.owner, account.data, reading.known.programs);
  if (account.executable) {
    const network = networkName(reading.endpoint, reading.liveEndpoint);
    return { kind: "program", network };
  }
  if (neuron) return { kind: "neuron", account: neuron };
  const token = decodeTokenAccount(account.owner, account.data);
  if (token) return { kind: "token", account: token };
  if (account.owner === SYSTEM_PROGRAM && account.data.length === 0) {
    return { kind: "wallet", lamports: account.lamports };
  }
  return { kind: "other", owner: account.owner, bytes: account.data.length };
}

export async function accountSubject(
  reading: Reading,
  address: string,
  account: Account,
): Promise<Decoded> {
  const { directory, programs } = reading.known;
  const neuron = decodeNeuronAccount(account.owner, account.data, programs);
  const llm = neuron ? null : decodeLlmAccount(account.owner, account.data, directory);
  const lane = decodeLaneAccount(account.owner, account.data);
  const isProgram = account.executable && directory.isLlm(address);
  const isRelated = Boolean(llm || isProgram || lane || address === LANE);
  const found = (subject: AccountSubject) => ({ llm, isRelated, subject });
  if (lane?.kind === "conversation") return found(await conversationSubject(reading, address));
  if (lane) return found({ kind: "lane", account: lane });
  if (address === LANE) return found({ kind: "laneProgram" });
  const model = modelSubject(reading, address, llm);
  if (model) return found(model);
  if (isProgram) return found({ kind: "llmProgram", onLane: onLane(reading) });
  return found(otherSubject(reading, account));
}
