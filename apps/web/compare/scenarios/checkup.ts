import type { Scenario } from "../scenario.ts";
import { scenarios as looking } from "../stages/checkupLooking.ts";
import { scenarios as removing } from "../stages/checkupRemoving.ts";

export const scenarios: readonly Scenario[] = [...looking, ...removing];
