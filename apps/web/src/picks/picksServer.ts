import type { Server } from "../server/Server.ts";
import { parseOpening } from "./answers.ts";
import type { Opening } from "./answers.ts";

const INFO = { path: "/rpc/info", timeoutMs: 10_000 };
const PICKS = { path: "/feed/picks", timeoutMs: 20_000 };

export const NOT_TAKEN = "Picks aren't being taken right now.";
export const NOT_TAKEN_TRY_AGAIN = `${NOT_TAKEN} Try again in a minute.`;

export async function loadOpening(server: Server): Promise<Opening> {
  try {
    const response = await server.read(INFO);
    return response.ok ? parseOpening(await response.json()) : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}

export async function postPicks(server: Server, body: object): Promise<unknown> {
  try {
    const response = await server.send(PICKS, body);
    return await response.json();
  } catch {
    return { error: "down", message: NOT_TAKEN_TRY_AGAIN };
  }
}
