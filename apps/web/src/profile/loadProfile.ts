import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { parseProfile } from "./parseProfile.ts";
import type { Profile } from "./profile.ts";

const READ_TIMEOUT_MS = 10_000;

export type ProfileAnswer =
  | { readonly kind: "found"; readonly profile: Profile }
  | { readonly kind: "none" | "closed" | "failed" };

export type ServerReply = {
  readonly status: number;
  readonly body: unknown;
};

const FAILED = { kind: "failed" } as const;

function saysThereIsNone({ status, body }: ServerReply): boolean {
  if (!isRecord(body)) return false;
  if (status === 200) return body["none"] === true;
  return status === 404 && body["error"] === "none";
}

function isProfileOf({ status, body }: ServerReply, wallet: string): boolean {
  return status === 200 && isRecord(body) && body["wallet"] === wallet;
}

export function profileAnswer(reply: ServerReply, wallet: string): ProfileAnswer {
  if (isProfileOf(reply, wallet)) {
    const profile = parseProfile(reply.body);
    return profile ? { kind: "found", profile } : FAILED;
  }
  if (saysThereIsNone(reply)) return { kind: "none" };
  return reply.status === 404 ? { kind: "closed" } : FAILED;
}

export async function loadProfile(server: Server, wallet: string): Promise<ProfileAnswer> {
  const path = `/feed/profile?wallet=${encodeURIComponent(wallet)}`;
  try {
    const response = await server.read({ path, timeoutMs: READ_TIMEOUT_MS });
    const body: unknown = await response.json().catch(() => null);
    return profileAnswer({ status: response.status, body }, wallet);
  } catch {
    return FAILED;
  }
}
