import { readChainHeads } from "../live/chainHeads.ts";
import type { ChainHeads } from "../live/chainHeads.ts";
import type { LiveChain } from "../live/liveChain.ts";
import { nowWriting } from "../live/nowWriting.ts";
import { recentBlocks } from "../live/recentBlocks.ts";
import { turnPhases } from "../live/turnPhases.ts";
import type { Turn } from "../live/parseTurn.ts";
import { whoseTurn } from "../live/turns.ts";
import type { Reading } from "../reading.ts";
import { Stale, unanswered } from "../rpc/errors.ts";
import type { StillWanted } from "../rpc/generation.ts";
import { loadVocab } from "../story/loadVocab.ts";
import { connected, setConnection } from "./connection.ts";
import { drawLive } from "./drawLive.ts";
import { readingOf } from "./explorer.ts";
import type { Explorer } from "./explorer.ts";
import { loadLive } from "./loadLive.ts";
import type { LiveRead } from "./liveRead.ts";

type Watch = {
  readonly explorer: Explorer;
  readonly reading: Reading;
  readonly read: LiveRead;
  readonly isOpening: boolean;
  isOver: boolean;
};

function arrived<Part extends keyof LiveRead>(watch: Watch, part: Part) {
  return (value: LiveRead[Part]) => {
    watch.read[part] = value;
    if (watch.isOpening && !watch.isOver) {
      drawLive(watch.explorer, watch.reading, watch.read, false);
    }
  };
}

const latestPhases = (reading: Reading, turn: Turn) =>
  turnPhases(reading, turn).catch((error: unknown) => {
    if (error instanceof Stale) throw error;
    return null;
  });

async function readParts(watch: Watch, chain: LiveChain, heads: ChainHeads, vocab: Promise<void>) {
  const { reading } = watch;
  const { last, active, inProgress } = whoseTurn(chain, heads.lastSlots);
  await Promise.all([
    recentBlocks(reading, heads.slot, 60).then(arrived(watch, "blocks")),
    inProgress
      ? vocab.then(() => nowWriting(reading, heads.heads, active)).then(arrived(watch, "now"))
      : null,
    last?.slots ? latestPhases(reading, last).then(arrived(watch, "phases")) : null,
    vocab,
  ]);
}

async function readLive(watch: Watch, chain: LiveChain): Promise<void> {
  const { explorer, reading, read, isOpening } = watch;
  if (isOpening) drawLive(explorer, reading, read, false);
  const source = { rpc: reading.rpc, vocabs: reading.caches.vocabs };
  const vocab = loadVocab(source, chain.model).then(
    () => undefined,
    () => undefined,
  );
  const heads = await readChainHeads(reading, chain);
  read.slot = heads.slot;
  read.lastSlots = heads.lastSlots;
  if (isOpening) connected(explorer);
  await readParts(watch, chain, heads, vocab);
  drawLive(explorer, reading, read, true);
}

function sayStuck({ explorer, reading, read }: Watch): void {
  reading.check();
  read.failed = true;
  drawLive(explorer, reading, read, false);
  setConnection(explorer, "bad");
}

function isOnPage({ board }: Explorer, chain: LiveChain): boolean {
  const { screen } = board.state();
  return screen.kind === "live" && !screen.read.failed && screen.chain.chain === chain.chain;
}

export async function viewLive(explorer: Explorer, check: StillWanted): Promise<boolean> {
  const chain = explorer.state.chain ?? (await loadLive(explorer));
  check();
  const reading = readingOf(explorer, check);
  const isOpening = !isOnPage(explorer, chain);
  const watch: Watch = { explorer, reading, read: {}, isOpening, isOver: false };
  try {
    await readLive(watch, chain);
  } catch (error) {
    if (!isOpening || !unanswered(error)) {
      watch.isOver = true;
      throw error;
    }
    sayStuck(watch);
    return false;
  }
  return true;
}
