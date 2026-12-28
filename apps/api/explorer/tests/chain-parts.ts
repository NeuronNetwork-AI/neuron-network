import type { Call } from "../lookup.ts";
import type { OVERVIEW } from "../overview.ts";
import type { ChainInfo } from "../schemas.ts";

type InfoPart = Partial<Pick<ChainInfo, "program" | "model" | "parts">> & {
  lane?: unknown;
  cast: Pick<ChainInfo["cast"][number], "session">[];
  turns: Pick<ChainInfo["turns"][number], "slots">[];
};

export const infoOf = (part: InfoPart): ChainInfo => part as ChainInfo;

type KnownCall =
  | [method: "getSlot", params: [typeof OVERVIEW.slot]]
  | [method: "getBlocks", params: [first: number, last: number]]
  | [method: "getBlock", params: [block: number, detail: typeof OVERVIEW.light]]
  | [method: "getMultipleAccounts", params: [accounts: string[], how: typeof OVERVIEW.head]]
  | [method: "getAccountInfo", params: [account: string, how: typeof OVERVIEW.head]]
  | [method: "getSignaturesForAddress", params: [account: string, how: typeof OVERVIEW.newest]]
  | [method: "getTransaction", params: [signature: string]];

export const knownCalls = (calls: Call[]): KnownCall[] => calls as KnownCall[];
