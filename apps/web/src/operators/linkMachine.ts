import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { toBase64 } from "../wallet/base64.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { parseWords } from "../wallet/wordsToSign.ts";
import type { WordsToSign } from "../wallet/wordsToSign.ts";
import { textOr } from "./fields.ts";

const TIMEOUT_MS = 10_000;
const NO_WORDS = "The words to sign didn't load. Try again in a moment.";

export type LinkRequest = {
  readonly server: Server;
  readonly wallet: ConnectedWallet | null;
  readonly machine: string;
  readonly onAskToSign: () => void;
};

export type LinkOutcome =
  | { readonly kind: "signed"; readonly answer: string; readonly command: string }
  | { readonly kind: "not-linked"; readonly answer: string };

type ToSign =
  | { readonly kind: "words"; readonly words: WordsToSign }
  | { readonly kind: "not-linked"; readonly answer: string };

function parseToSign(isOk: boolean, made: unknown): ToSign {
  if (!isOk) {
    const { message } = isRecord(made) ? made : {};
    const answer = textOr(message, "") || "That machine can't be linked here.";
    return { kind: "not-linked", answer };
  }
  const words = parseWords(made);
  return words ? { kind: "words", words } : { kind: "not-linked", answer: NO_WORDS };
}

async function askForWords(server: Server, wallet: string, machine: string): Promise<ToSign> {
  const query = `wallet=${encodeURIComponent(wallet)}&machine=${encodeURIComponent(machine)}`;
  try {
    const call = { path: `/feed/operators/link?${query}`, timeoutMs: TIMEOUT_MS };
    const response = await server.read(call);
    return parseToSign(response.ok, await response.json());
  } catch {
    return { kind: "not-linked", answer: NO_WORDS };
  }
}

async function signatureOf(wallet: ConnectedWallet, words: WordsToSign): Promise<string | null> {
  try {
    return toBase64(await wallet.signWords(words));
  } catch {
    return null;
  }
}

export async function linkMachine(request: LinkRequest): Promise<LinkOutcome> {
  const { server, wallet, machine, onAskToSign } = request;
  if (!wallet) return { kind: "not-linked", answer: "Connect your wallet first." };
  const toSign = await askForWords(server, wallet.address, machine);
  if (toSign.kind === "not-linked") return toSign;
  onAskToSign();
  const signature = await signatureOf(wallet, toSign.words);
  if (signature === null) {
    return { kind: "not-linked", answer: "Nothing was linked, because the wallet didn't sign." };
  }
  const { text, signIn } = toSign.words;
  const words = toBase64(new TextEncoder().encode(text));
  const command = `neuron-node link --to ${signIn.uri} --data-dir "<the folder you gave --data-dir>" --words ${words} --signature ${signature}`;
  const answer =
    "Signed. Now run this on the machine, within five minutes. The machine signs too, and the link counts only when both have.";
  return { kind: "signed", answer, command };
}
