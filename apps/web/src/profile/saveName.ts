import type { Character } from "../character/character.ts";
import { isText } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { toBase64 } from "../wallet/base64.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { parseProfile } from "./parseProfile.ts";
import type { Profile } from "./profile.ts";

const CALL = { path: "/feed/profile", timeoutMs: 20_000 };
const CANNOT_CHANGE = "Profiles can't be changed right now. Try again in a minute.";
const NOT_SIGNED = "Nothing was saved, because the wallet didn't sign it.";
export const NOT_THROUGH = "That didn't go through. Check your connection and try again.";

export type NameChange = {
  readonly wallet: ConnectedWallet;
  readonly character: Character;
  readonly name: string;
};

export type SaveResult =
  | { readonly kind: "saved"; readonly profile: Profile }
  | { readonly kind: "not-saved"; readonly reason: string };

const notSaved = (reason: string): SaveResult => ({ kind: "not-saved", reason });

function reasonIn({ message }: JsonRecord): SaveResult {
  return notSaved(isText(message) && message ? message : CANNOT_CHANGE);
}

async function post(server: Server, body: object): Promise<JsonRecord> {
  const response = await server.send(CALL, body);
  const answer: unknown = await response.json().catch(() => ({ message: CANNOT_CHANGE }));
  if (!isRecord(answer)) throw new TypeError("the server's answer is not an object");
  return answer;
}

function sheetFor({ wallet, character, name }: NameChange): object {
  const { name: characterName, trait, type, love } = character;
  const unchanged = { name: characterName, trait, type, love };
  return { wallet: wallet.address, name, character: unchanged, visit: false };
}

async function sendSigned(server: Server, message: string, signature: Uint8Array) {
  const answer = await post(server, { message, signature: toBase64(signature) });
  if (!answer["ok"]) return reasonIn(answer);
  const profile = parseProfile(answer["profile"]);
  return profile ? ({ kind: "saved", profile } as const) : notSaved(NOT_THROUGH);
}

export async function saveName(
  server: Server,
  change: NameChange,
  askToApprove: () => void,
): Promise<SaveResult> {
  const first = await post(server, sheetFor(change));
  const message = first["sign"];
  if (!isText(message) || !message) return reasonIn(first);
  askToApprove();
  const signature = await change.wallet.sign(new TextEncoder().encode(message)).catch(() => null);
  return signature ? sendSigned(server, message, signature) : notSaved(NOT_SIGNED);
}
