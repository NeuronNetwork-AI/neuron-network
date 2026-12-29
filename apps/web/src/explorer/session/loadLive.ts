import { fetchLive } from "../live/fetchLive.ts";
import { forgetOldChain } from "../reading.ts";
import type { LiveChain } from "../live/liveChain.ts";
import type { Explorer } from "./explorer.ts";
import { deadline } from "./world.ts";

export async function loadLive(explorer: Explorer): Promise<LiveChain> {
  const { world, live, directory, caches, state } = explorer;
  const info = () => world.fetch(`${live}/info`, { cache: "no-store", signal: deadline() });
  const chain = await fetchLive(info, directory);
  forgetOldChain(caches, state.chain?.chain, chain.chain);
  state.chain = chain;
  state.naming = explorer.nameServer(chain);
  return chain;
}
