import type { Directory } from "../programs/labels.ts";
import { liveChain } from "./liveChain.ts";
import type { LiveChain } from "./liveChain.ts";
import { parseInfo } from "./parseInfo.ts";

export type FetchInfo = () => Promise<Response>;

export async function fetchLive(fetchInfo: FetchInfo, directory: Directory): Promise<LiveChain> {
  const json: unknown = await (await fetchInfo()).json();
  const info = parseInfo(json);
  if (!info) throw new Error("can't read this network's /info");
  return liveChain(info, directory);
}
