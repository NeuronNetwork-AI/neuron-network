import type { Feature } from "./api.ts";

export { createApi, isTooLong, isUnreadable, typed } from "./api.ts";
export type { Api, Feature } from "./api.ts";
export { documented, logOf, refusal, ServerFailed } from "./schemas.ts";

export async function documentOf(features: Feature[]): Promise<unknown> {
  const { documentOf: written } = await import("./document.ts");
  return written(features);
}
