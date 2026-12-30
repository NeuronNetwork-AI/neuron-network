import { decodeBase58 } from "../../bytes/base58.ts";
import { networkName } from "../network/endpoint.ts";
import { isLive, liveNow } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { resultOf } from "../rpc/client.ts";
import type { RpcAnswer } from "../rpc/client.ts";
import { methodMissing } from "../rpc/errors.ts";
import { parseAccountInfo, parseSignatures } from "../rpc/parseAccount.ts";
import { readable } from "../rpc/unreadable.ts";
import { keyOnlySentence, missingSentence } from "../words/absentSentence.ts";
import type { PostQuantumKey } from "../words/absentSentence.ts";
import { plain } from "../words/parts.ts";
import { accountReport } from "./accountReport.ts";
import type { Common, FoundAccount, History } from "./accountReport.ts";
import { postQuantumKey } from "./pqKey.ts";
import type { Sha256 } from "./pqKey.ts";
import type { Pause } from "./summaries.ts";

export type Effects = { readonly sha256: Sha256 | undefined; readonly pause: Pause };

export type AddressReport = (Common & { readonly kind: "keyOnly" | "absent" }) | FoundAccount;

const HISTORY_LENGTH = 25;

function signatureHistory(answer: RpcAnswer | undefined): History {
  if (answer && !answer.ok) {
    const message = methodMissing(answer.error) ? undefined : answer.error.message;
    return { kind: "failed", message };
  }
  return { kind: "signatures", entries: parseSignatures(resultOf(answer)) ?? [] };
}

async function fetchAddress(reading: Reading, address: string) {
  if (address.length > 64 || decodeBase58(address)?.length !== 32) {
    throw new Error("That isn't a valid address.");
  }
  const [info, signatures] = await reading.rpc.batch([
    ["getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]],
    ["getSignaturesForAddress", [address, { limit: HISTORY_LENGTH }]],
  ]);
  if (info && !info.ok) throw info.error;
  const account = readable(parseAccountInfo(resultOf(info)), "account");
  return { account, history: signatureHistory(signatures) };
}

function absentReport(
  reading: Reading,
  address: string,
  key: PostQuantumKey | null,
  history: History,
): AddressReport {
  const name = reading.known.directory.label(address);
  const voice = liveNow(reading)?.bySigner.get(address)?.name;
  const common = { address, key, history };
  if (voice !== undefined || key) {
    const sentence = [plain(keyOnlySentence(voice, key))];
    return { ...common, kind: "keyOnly", title: name || "Key", sentence };
  }
  const network = networkName(reading.endpoint, reading.liveEndpoint);
  const sentence = [plain(missingSentence(network, isLive(reading)))];
  return { ...common, kind: "absent", title: name || "Account", sentence };
}

export async function readAddress(
  reading: Reading,
  address: string,
  effects: Effects,
): Promise<AddressReport> {
  const { account, history } = await fetchAddress(reading, address);
  const key = await postQuantumKey(reading, address, effects.sha256);
  if (account !== "absent") {
    return accountReport(reading, { address, account, key, history }, effects.pause);
  }
  reading.check();
  return absentReport(reading, address, key, history);
}
