import type { Scenario } from "../scenario.ts";
import { holderScenes } from "../stages/terminalHolder.ts";
import { homeScenes } from "../stages/terminalHome.ts";
import { talkScenes } from "../stages/terminalTalk.ts";

export const scenarios: readonly Scenario[] = [...homeScenes, ...talkScenes, ...holderScenes];
