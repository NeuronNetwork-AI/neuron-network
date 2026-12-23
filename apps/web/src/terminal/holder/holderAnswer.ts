import type { Server } from "../../server/Server.ts";
import { isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { textOr } from "../conversation/reply.ts";
import { passFrom } from "./pass.ts";
import type { Pass } from "./pass.ts";

const UNREACHABLE = "The terminal can't be reached. Check your connection and try again.";
const NOT_OPEN = "Signing in isn't open right now.";
const HOLDER_PATH = "/feed/holder";
const SIGN_IN_TIMEOUT_MS = 75_000;

export type HolderAnswer = {
  readonly sign: string | null;
  readonly pass: Pass | null;
  readonly message: string;
  readonly holdsNone: boolean;
};

export function holderAnswer(body: unknown): HolderAnswer {
  const fields = isRecord(body) ? body : {};
  return {
    sign: isText(fields["sign"]) && fields["sign"] ? fields["sign"] : null,
    pass: passFrom(fields),
    message: textOr(fields["message"], "") || NOT_OPEN,
    holdsNone: Boolean(fields["none"]),
  };
}

export async function postHolder(server: Server, body: object): Promise<HolderAnswer> {
  try {
    const call = { path: HOLDER_PATH, timeoutMs: SIGN_IN_TIMEOUT_MS };
    const response = await server.send(call, body);
    return holderAnswer(await response.json());
  } catch {
    return holderAnswer({ message: UNREACHABLE });
  }
}
