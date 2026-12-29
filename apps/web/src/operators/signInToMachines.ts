import { isRecord } from "../server/records.ts";
import { toBase64 } from "../wallet/base64.ts";
import { passFrom } from "../wallet/pass.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { parseWords } from "../wallet/wordsToSign.ts";
import type { WordsToSign } from "../wallet/wordsToSign.ts";
import { textOr } from "./fields.ts";
import { endMachinesSignIn, keepMachinesPass, readMachinesPass } from "./machinesPass.ts";
import type { PassKeeper } from "./machinesPass.ts";
import { signedOut } from "./yourMachines.ts";
import type { Look } from "./yourMachines.ts";

const TIMEOUT_MS = 10_000;
const NOT_SIGNED = "The wallet didn't sign, so its machines aren't shown.";
const NOT_LOADED = "Signing in didn't work just now. Try again in a moment.";

export type SigningIn = {
  readonly keeper: PassKeeper;
  readonly wallet: ConnectedWallet;
  readonly onAskToSign: () => void;
  readonly isConnected: () => boolean;
};

type Answer = { readonly status: number; readonly body: unknown };

async function post({ server }: PassKeeper, body: object): Promise<Answer> {
  try {
    const call = { path: "/feed/operators/sign-in", timeoutMs: TIMEOUT_MS };
    const response = await server.send(call, body);
    return { status: response.status, body: await response.json() };
  } catch {
    return { status: 0, body: null };
  }
}

function notSignedIn(wallet: string, { status, body }: Answer): Look {
  if (status === 404) return { kind: "closed", wallet };
  const { message } = isRecord(body) ? body : {};
  return signedOut(wallet, textOr(message, "") || NOT_LOADED);
}

async function sendSignature(signingIn: SigningIn, words: WordsToSign) {
  const { keeper, wallet, isConnected } = signingIn;
  const signature = await wallet.signWords(words).catch(() => null);
  if (!signature || !isConnected()) return signedOut(wallet.address, NOT_SIGNED);
  const answer = await post(keeper, { message: words.text, signature: toBase64(signature) });
  const pass = passFrom(answer.body);
  if (!pass) return notSignedIn(wallet.address, answer);
  keepMachinesPass(keeper, pass);
  if (!isConnected()) endMachinesSignIn(keeper);
  return null;
}

export async function signInToMachines(signingIn: SigningIn): Promise<Look | null> {
  const { keeper, wallet, onAskToSign } = signingIn;
  if (readMachinesPass(keeper, wallet.address)) return null;
  const answer = await post(keeper, { wallet: wallet.address });
  const words = parseWords(answer.body);
  if (!words) return notSignedIn(wallet.address, answer);
  onAskToSign();
  return sendSignature(signingIn, words);
}
