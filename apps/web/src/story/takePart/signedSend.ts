import { isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { JsonRecord } from "../../server/records.ts";
import type { Server } from "../../server/Server.ts";
import { toBase64 } from "../../wallet/base64.ts";
import type { ConnectedWallet } from "../../wallet/wallet.ts";

const TIMEOUT_MS = 20_000;

export type Sending = {
  readonly server: Server;
  readonly path: string;
  readonly me: ConnectedWallet;
  readonly sheet: object;
  readonly unreadable: string;
  readonly askToApprove: () => void;
};

export type SendResult =
  | { readonly kind: "unsigned" }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "taken"; readonly answer: JsonRecord };

async function post({ server, path, unreadable }: Sending, body: object): Promise<JsonRecord> {
  const response = await server.send({ path, timeoutMs: TIMEOUT_MS }, body);
  const answer: unknown = await response.json().catch(() => ({ message: unreadable }));
  if (!isRecord(answer)) throw new TypeError("the server's answer is not an object");
  return answer;
}

const refused = ({ message }: JsonRecord): SendResult => ({
  kind: "refused",
  reason: isText(message) ? message : "",
});

export async function signedSend(sending: Sending): Promise<SendResult> {
  const first = await post(sending, sending.sheet);
  const message = first["sign"];
  if (!isText(message) || !message) return refused(first);
  sending.askToApprove();
  const bytes = new TextEncoder().encode(message);
  const signature = await sending.me.sign(bytes).catch(() => null);
  if (!signature) return { kind: "unsigned" };
  const second = await post(sending, { message, signature: toBase64(signature) });
  return second["ok"] ? { kind: "taken", answer: second } : refused(second);
}
