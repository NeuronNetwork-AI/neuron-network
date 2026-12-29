import { NEURON_MINT } from "../wallet-gate/index.ts";
import { chainOf } from "./chain.ts";
import type { ChainSettings } from "./chain.ts";
import { filesOf } from "./files.ts";
import type { Files } from "./files.ts";
import { laneAndLending } from "./lane.ts";
import type { LendingSettings } from "./lane.ts";
import { Options } from "./options.ts";
import type { Env } from "./options.ts";
import type { PrivateSettings } from "../private-questions/index.ts";
import { privateOf } from "./private.ts";
import { modelOf, storyOf } from "./story.ts";
import type { StorySettings } from "./story.ts";
import { webOf } from "./web.ts";
import type { WebSettings } from "./web.ts";

const PRICE_URL = "https://lite-api.jup.ag/price/v3";
const SITE = "https://neuronnetwork.dev";
const GATE_VARIABLES = /^(GATE_|HOLDERS_|HELIUS_API_KEY$)/;
const REPORTS_MB = 1024;
const MB = 1024 * 1024;
const ODD_AFTER = 3;

export type Features = { asks: boolean; picks: boolean; characters: boolean; readerTerminal: boolean; operators: boolean; pages: boolean };
export type Settings = {
  model: string;
  web: WebSettings;
  story: StorySettings;
  chain: ChainSettings;
  features: Features;
  files: Files;
  reports: { maxBytes: number; oddAfter: number };
  gate: { env: Env; mint: string; priceUrl: string };
  lending: LendingSettings | null;
  privateQuestions: PrivateSettings | null;
  site: string;
};

function reportsOf(options: Options): Settings["reports"] {
  const odd = options.variable("TERMINAL_OPERATORS_ODD_AFTER");
  const oddAfter = Number(odd ?? ODD_AFTER);
  if (!Number.isSafeInteger(oddAfter) || oddAfter < 1) throw new Error(`TERMINAL_OPERATORS_ODD_AFTER must be a whole number of blocks, 1 or more, not ${odd}`);
  const maxBytes = Number(options.variable("TERMINAL_OPERATORS_MAX_MB") ?? REPORTS_MB) * MB;
  return { maxBytes: Number.isNaN(maxBytes) ? Infinity : maxBytes, oddAfter };
}

function featuresOf(options: Options): Features {
  return {
    asks: options.isOn("asks", "VISITOR_ASKS"),
    picks: options.isOn("picks", "READER_PICKS"),
    characters: options.isOn("characters", "READER_CHARACTERS"),
    readerTerminal: options.isOn("reader-terminal", "READER_TERMINAL"),
    operators: options.isOn("operators", "OPERATORS"),
    pages: options.isOn("pages", "STORY_PAGES"),
  };
}

export function settingsFrom(argv: readonly string[], env: Env): Settings {
  const options = new Options(argv, env);
  const model = modelOf(options);
  const chain = chainOf(options);
  const reports = reportsOf(options);
  const files = filesOf(options, chain);
  const story = storyOf(options, files.pages);
  const site = (options.variable("SITE_URL") ?? SITE).replace(/\/+$/, "");
  const { lane, lending } = laneAndLending(options, site);
  return {
    model,
    web: webOf(options, { serves: story.record === null }),
    story,
    chain: { ...chain, lane },
    features: featuresOf(options),
    files,
    reports,
    gate: { env: options.named(GATE_VARIABLES), mint: options.variable("HOLDERS_MINT") ?? NEURON_MINT, priceUrl: options.variable("HOLDERS_PRICE_URL") ?? PRICE_URL },
    lending,
    privateQuestions: privateOf(options),
    site,
  };
}
