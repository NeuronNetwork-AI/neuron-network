import type { Feature } from "../contract/index.ts";
import type { Allowed } from "../http/index.ts";
import { picksRoutes } from "../picks/index.ts";
import type { PicksParts } from "../picks/index.ts";

export type WebParts = { allowed: Allowed; picks: Omit<PicksParts, "allowed"> };

export function everyFeature({ allowed, picks }: WebParts): Feature[] {
  return [picksRoutes({ allowed, ...picks })];
}
