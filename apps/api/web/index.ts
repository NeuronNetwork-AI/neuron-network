import type { Feature } from "../contract/index.ts";
import { explorerRoutes } from "../explorer/index.ts";
import type { ExplorerParts } from "../explorer/index.ts";
import type { Allowed } from "../http/index.ts";
import { picksRoutes } from "../picks/index.ts";
import type { PicksParts } from "../picks/index.ts";

export type WebParts = { allowed: Allowed; explorer: Omit<ExplorerParts, "allowed">; picks: Omit<PicksParts, "allowed"> };

export function everyFeature({ allowed, explorer, picks }: WebParts): Feature[] {
  return [picksRoutes({ allowed, ...picks }), explorerRoutes({ allowed, ...explorer })];
}
