import type { Server } from "../server/Server.ts";
import { readStillApproved } from "./checkupServer.ts";

const PAUSE_MS = 2_000;
const LONGEST_WAIT_MS = 90_000;
const MOST_READS = 20;

const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

export async function waitUntilRemoved(
  server: Server,
  owner: string,
  accounts: readonly string[],
): Promise<ReadonlySet<string>> {
  const wanted = [...new Set(accounts)];
  const end = Date.now() + LONGEST_WAIT_MS;
  let gone: ReadonlySet<string> = new Set();
  for (let read = 1; read <= MOST_READS && Date.now() < end; read += 1) {
    await pause();
    const still = await readStillApproved(server, owner).catch(() => null);
    if (!still) continue;
    gone = new Set(wanted.filter((account) => !still.has(account)));
    if (gone.size === wanted.length) return gone;
  }
  return gone;
}
