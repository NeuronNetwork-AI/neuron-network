import { LLM_DEVNET_MODEL } from "../programs/labels.ts";
import { DEVNET } from "../network/endpoint.ts";
import { loadVocab } from "../story/loadVocab.ts";
import { glossaryFacts } from "../words/glossaryFacts.ts";
import type { Network } from "./board.ts";
import { rpcOf } from "./explorer.ts";
import type { Explorer } from "./explorer.ts";

function modelInView({ state, live }: Explorer): string | undefined {
  if (state.endpoint === live) return state.chain?.model;
  return state.endpoint === DEVNET ? LLM_DEVNET_MODEL : undefined;
}

async function factsNow(explorer: Explorer, isOpen: boolean) {
  const model = modelInView(explorer);
  if (!model || !isOpen) return null;
  try {
    const source = { rpc: rpcOf(explorer), vocabs: explorer.caches.vocabs };
    return glossaryFacts(await loadVocab(source, model));
  } catch {
    return null;
  }
}

export async function fillGlossaryFacts(explorer: Explorer, isOpen: boolean): Promise<void> {
  const at = explorer.state.endpoint;
  const facts = await factsNow(explorer, isOpen);
  if (explorer.state.endpoint === at) explorer.board.change({ facts });
}

function networkShown(explorer: Explorer, form: number): Network {
  const { endpoint, token, fellBack, chain } = explorer.state;
  const onLive = endpoint === explorer.live;
  const lane = onLive && Boolean(chain?.lane);
  const hasKeys = onLive && chain?.keysFrom !== undefined;
  return { endpoint, live: explorer.live, token, fellBack, lane, hasKeys, form };
}

export function syncGlossary(explorer: Explorer, isOpen: boolean): void {
  const form = explorer.board.state().network?.form ?? 0;
  explorer.board.change({ network: networkShown(explorer, form) });
  void fillGlossaryFacts(explorer, isOpen);
}

export function syncEndpoint(explorer: Explorer, isOpen: boolean): void {
  const form = (explorer.board.state().network?.form ?? 0) + 1;
  explorer.board.change({ network: networkShown(explorer, form) });
  void fillGlossaryFacts(explorer, isOpen);
}
