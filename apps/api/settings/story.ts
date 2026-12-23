import { MODELS } from "../../../packages/model-client/index.cjs";
import type { Options } from "./options.ts";

const SMOLLM2 = "smollm2-360m-instruct";
const SEEDS = 1e9;

export type PagesOnSolana = { url: string | undefined; key: string | undefined; id: number; program: string | undefined; log: string | null; priority: number };
export type StorySettings = { turns: number; seasonTurns: number; pauseMs: number; seed: number; record: string | null; soFar: boolean; debug: boolean; pages: PagesOnSolana | null };

export function modelOf(options: Options): string {
  const model = options.either("model", "NEURON_MODEL") ?? SMOLLM2;
  if (model === true) throw new Error(`--model needs the name of a model, such as ${SMOLLM2}`);
  if (Object.hasOwn(MODELS, model)) throw new Error(`NEURON_MODEL or --model names a chat model, such as ${SMOLLM2}, and ${model} isn't one`);
  return model;
}

function pagesOf(options: Options, log: string | null): PagesOnSolana {
  return {
    url: options.variable("PAGES_RPC_URL"),
    key: options.variable("PAGES_KEY") ?? options.variable("PAGES_KEYPAIR"),
    id: Number(options.variable("PAGES_ID") ?? 1),
    program: options.variable("PAGES_PROGRAM"),
    log,
    priority: Number(options.variable("PAGES_PRIORITY") ?? 0),
  };
}

function numberOr(given: string | true | undefined, { unset, unread }: { unset: number; unread: number }): number {
  const value = Number(given ?? unset);
  return Number.isNaN(value) ? unread : value;
}

export function storyOf(options: Options, pagesLog: string | null): StorySettings {
  const record = options.option("record") ?? null;
  if (record === true) throw new Error("--record needs the name of a file to write");
  return {
    turns: numberOr(options.option("turns"), { unset: Infinity, unread: 0 }),
    seasonTurns: numberOr(options.either("season-turns", "SEASON_TURNS"), { unset: Infinity, unread: Infinity }),
    pauseMs: numberOr(options.either("pause-ms", "TURN_PAUSE_MS"), { unset: 0, unread: 0 }),
    seed: Number(options.option("seed") ?? Date.now() % SEEDS),
    record,
    soFar: options.isOn("so-far", "STORY_SO_FAR"),
    debug: options.variable("STORY_DEBUG") !== undefined,
    pages: options.isOn("pages", "STORY_PAGES") ? pagesOf(options, pagesLog) : null,
  };
}
