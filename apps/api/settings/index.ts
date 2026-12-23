import type { Env } from "./options.ts";
import { settingsFrom } from "./settings.ts";
import type { Settings } from "./settings.ts";

export type { ChainSettings, SequencerKey, Settlement } from "./chain.ts";
export type { Files } from "./files.ts";
export type { LaneSettings } from "./lane.ts";
export type { Settings } from "./settings.ts";

export const readSettings = ({ argv = process.argv.slice(2), env = process.env }: { argv?: readonly string[]; env?: Env } = {}): Settings => settingsFrom(argv, env);
