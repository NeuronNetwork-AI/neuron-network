import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";

const TIMEOUT_MS = 10_000;
const UNKNOWN_ANSWER = "The check gave an answer this page doesn't know.";

const SAYS: ReadonlyMap<unknown, string> = new Map([
  ["invited", "Let in. Your machine takes work by itself now."],
  [
    "waiting",
    "Waiting. The team has your request and hasn't let the machine in yet. Leave it running.",
  ],
  [
    "unknown",
    "Not known. This address hasn't asked to join. Start the machine, and check that it can reach neuronnetwork.dev.",
  ],
]);

const REFUSALS: ReadonlyMap<number, string> = new Map([
  [400, "That isn't a machine's address. It is the one the program prints on its first start."],
  [429, "Too many checks. Try again in a few seconds."],
]);

function refusalOf(status: number): string {
  return REFUSALS.get(status) ?? "Requests to join aren't being taken here right now.";
}

async function stateSaid(response: Response): Promise<string> {
  try {
    const answer: unknown = await response.json();
    return (isRecord(answer) && SAYS.get(answer["state"])) || UNKNOWN_ANSWER;
  } catch {
    return UNKNOWN_ANSWER;
  }
}

export async function checkJoinStatus(server: Server, key: string): Promise<string> {
  const path = `/feed/operators/status?key=${encodeURIComponent(key)}`;
  try {
    const response = await server.read({ path, timeoutMs: TIMEOUT_MS });
    return response.ok ? await stateSaid(response) : refusalOf(response.status);
  } catch {
    return "The check didn't get through. Try again in a moment.";
  }
}
