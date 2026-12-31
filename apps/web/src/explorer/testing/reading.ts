import { fetchLive } from "../live/fetchLive.ts";
import { DEVNET } from "../network/endpoint.ts";
import { createDirectory } from "../programs/labels.ts";
import { loadPrograms } from "../programs/loadPrograms.ts";
import { createCaches } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { createRpc } from "../rpc/client.ts";
import { fakeNode } from "./fakeNode.ts";
import type { NodeScript } from "./fakeNode.ts";

export const LIVE = "http://127.0.0.1:4174/rpc";

export async function readingOf(script: NodeScript): Promise<Reading> {
  const fetch = fakeNode(script);
  const endpoint = script.info ? LIVE : DEVNET;
  const directory = createDirectory();
  const programs = await loadPrograms(fetch, directory);
  const chain = script.info ? await fetchLive(() => fetch(`${LIVE}/info`), directory) : undefined;
  return {
    endpoint,
    liveEndpoint: LIVE,
    rpc: createRpc({ endpoint, token: "", fetch, deadline: () => null }),
    known: { directory, programs },
    chain,
    caches: createCaches(),
    check: () => undefined,
  };
}

export const noPause = { sha256: undefined, pause: async () => undefined };
