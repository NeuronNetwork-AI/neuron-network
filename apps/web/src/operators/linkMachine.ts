import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { toBase64 } from "../wallet/base64.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { textOr } from "./fields.ts";

const TIMEOUT_MS = 10_000;
const PUBLIC_SITE = "https://neuronnetwork.dev";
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
  | { readonly kind: "words"; readonly message: string; readonly at: number }
  | { readonly kind: "not-linked"; readonly answer: string };

function parseToSign(isOk: boolean, made: unknown): ToSign {
  const { message, at } = isRecord(made) ? made : {};
  if (!isOk) {
    const answer = textOr(message, "") || "That machine can't be linked here.";
    return { kind: "not-linked", answer };
  }
  if (typeof message !== "string" || typeof at !== "number") {
    return { kind: "not-linked", answer: NO_WORDS };
  }
  return { kind: "words", message, at };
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

async function signatureOf(wallet: ConnectedWallet, message: string): Promise<string | null> {
  try {
    const signature = await wallet.sign(new TextEncoder().encode(message));
    return toBase64(signature);
  } catch {
    return null;
  }
}

export async function linkMachine(request: LinkRequest): Promise<LinkOutcome> {
  const { server, wallet, machine, onAskToSign } = request;
  if (!wallet) return { kind: "not-linked", answer: "Connect your wallet first." };
  const words = await askForWords(server, wallet.address, machine);
  if (words.kind === "not-linked") return words;
  onAskToSign();
  const signature = await signatureOf(wallet, words.message);
  if (signature === null) {
    return { kind: "not-linked", answer: "Nothing was linked, because the wallet didn't sign." };
  }
  const site = server.isLocal ? server.address : PUBLIC_SITE;
  const command = `neuron-node link --to ${site} --data-dir "<the folder you gave --data-dir>" --wallet ${wallet.address} --at ${words.at} --signature ${signature}`;
  const answer =
    "Signed. Now run this on the machine, within five minutes. The machine signs too, and the link counts only when both have.";
  return { kind: "signed", answer, command };
}
