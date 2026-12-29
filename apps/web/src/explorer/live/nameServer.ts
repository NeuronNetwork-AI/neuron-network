import { encodeBase58 } from "../../bytes/base58.ts";
import type { Directory } from "../programs/labels.ts";
import type { Rpc } from "../rpc/client.ts";
import { accountData } from "../rpc/parseAccount.ts";
import { conversationOwner } from "../rpc/parseConversation.ts";
import { valueOf } from "../rpc/shapes.ts";
import type { LiveChain } from "./liveChain.ts";

const SERVER = "The story's server";

async function authority(rpc: Rpc, chain: LiveChain): Promise<string | null> {
  const session = chain.cast[0]?.session;
  if (session === undefined) return null;
  if (chain.lane) {
    return conversationOwner(await rpc.call("getConversation", [chain.session]));
  }
  const slice = { encoding: "base64", dataSlice: { offset: 0, length: 32 } };
  const account = valueOf(await rpc.call("getAccountInfo", [session, slice]));
  const data = accountData(account);
  return data && data.length === 32 ? encodeBase58(data) : null;
}

export function createServerNamer(rpc: Rpc, directory: Directory) {
  let namedOn: string | undefined;
  return async (chain: LiveChain): Promise<void> => {
    if (namedOn === chain.chain) return;
    try {
      const address = await authority(rpc, chain);
      if (!address) return;
      directory.name(address, SERVER);
      namedOn = chain.chain;
    } catch {
      return;
    }
  };
}
