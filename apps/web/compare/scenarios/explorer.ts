import type { Scenario } from "../scenario.ts";
import { addresses } from "../explorer/addresses.ts";
import { details } from "../explorer/details.ts";
import { overviews } from "../explorer/overviews.ts";
import { onceDrawn } from "../explorer/see.ts";

export const scenarios: readonly Scenario[] = [...overviews, ...details, ...addresses].map(
  onceDrawn,
);
