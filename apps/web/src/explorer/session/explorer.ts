import { createServerNamer } from "../live/nameServer.ts";
import type { LiveChain } from "../live/liveChain.ts";
import { firstChoice } from "../network/choice.ts";
import { liveEndpoint } from "../network/endpoint.ts";
import { createDirectory } from "../programs/labels.ts";
import type { Directory } from "../programs/labels.ts";
import { loadPrograms } from "../programs/loadPrograms.ts";
import type { Programs } from "../programs/loadPrograms.ts";
import { createCaches } from "../reading.ts";
import type { Caches, Reading } from "../reading.ts";
import { createRpc } from "../rpc/client.ts";
import type { Rpc } from "../rpc/client.ts";
import { createGeneration } from "../rpc/generation.ts";
import type { Generation, StillWanted } from "../rpc/generation.ts";
import type { Board } from "./board.ts";
import { createFreshness } from "./freshness.ts";
import type { Freshness } from "./freshness.ts";
import { createHeight } from "./height.ts";
import type { Height } from "./height.ts";
import { deadline } from "./world.ts";
import type { World } from "./world.ts";

type State = {
  endpoint: string;
  token: string;
  picked: boolean;
  fellBack: boolean;
  chain: LiveChain | undefined;
  programs: Programs;
  lastOk: number;
  sections: number;
  focusNext: boolean;
  naming: Promise<void>;
  timer: ReturnType<typeof setTimeout> | undefined;
};

export type Explorer = {
  readonly world: World;
  readonly board: Board;
  readonly state: State;
  readonly live: string;
  readonly directory: Directory;
  readonly caches: Caches;
  readonly generation: Generation;
  readonly height: Height;
  readonly fresh: Freshness;
  readonly programsLoaded: Promise<void>;
  readonly nameServer: (chain: LiveChain) => Promise<void>;
};

export function rpcOf({ state, world }: Explorer): Rpc {
  const { endpoint, token } = state;
  return createRpc({ endpoint, token, fetch: world.fetch, deadline });
}

export function readingOf(explorer: Explorer, check: StillWanted): Reading {
  const { state, live, directory, caches } = explorer;
  const known = { directory, programs: state.programs };
  const rpc = rpcOf(explorer);
  const { endpoint, chain } = state;
  return { endpoint, liveEndpoint: live, rpc, known, chain, caches, check };
}

function firstState(world: World): State {
  const choice = firstChoice(world.place, world.stores);
  return {
    ...choice,
    fellBack: false,
    chain: undefined,
    programs: new Map(),
    lastOk: 0,
    sections: 0,
    focusNext: false,
    naming: Promise.resolve(),
    timer: undefined,
  };
}

export function createExplorer(world: World, board: Board): Explorer {
  const directory = createDirectory();
  const state = firstState(world);
  const fetchIdl = (path: string) => world.fetch(path, { signal: deadline() });
  const programsLoaded = loadPrograms(fetchIdl, directory).then((programs) => {
    state.programs = programs;
  });
  const current = () => rpcOf(explorer);
  const rpc: Rpc = {
    batch: (calls) => current().batch(calls),
    call: (method, params) => current().call(method, params),
  };
  const explorer: Explorer = {
    world,
    board,
    state,
    live: liveEndpoint(world.place),
    directory,
    caches: createCaches(),
    generation: createGeneration(),
    height: createHeight(world.view),
    fresh: createFreshness(),
    programsLoaded,
    nameServer: createServerNamer(rpc, directory),
  };
  return explorer;
}
