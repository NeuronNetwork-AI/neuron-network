import type { Feature } from "../contract/index.ts";
import { explorerRoutes } from "../explorer/index.ts";
import type { ExplorerParts } from "../explorer/index.ts";
import type { Allowed } from "../http/index.ts";
import { operatorsRoutes } from "../operators/index.ts";
import type { OperatorsParts } from "../operators/index.ts";
import { picksRoutes } from "../picks/index.ts";
import type { PicksParts } from "../picks/index.ts";
import { storyRoutes } from "../story/index.ts";
import type { StoryParts } from "../story/index.ts";

export type WebParts = { allowed: Allowed; explorer: Omit<ExplorerParts, "allowed">; picks: Omit<PicksParts, "allowed">; operators: Omit<OperatorsParts, "allowed">; story: Omit<StoryParts, "allowed"> };

export function everyFeature({ allowed, explorer, picks, operators, story }: WebParts): Feature[] {
  return [picksRoutes({ allowed, ...picks }), explorerRoutes({ allowed, ...explorer }), operatorsRoutes({ allowed, ...operators }), storyRoutes({ allowed, ...story })];
}
