import openapiTS, { astToString } from "openapi-typescript";
import fs from "node:fs";
import { createApi } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { picksRoutes } from "../picks/index.ts";

export const DOCUMENT = new URL("../contract/openapi.json", import.meta.url);
export const SITE_TYPES = new URL("../../site/api-types.d.ts", import.meta.url);

const unused = (): never => {
  throw new Error("The contract is written without answering a request");
};
const allowed = (): boolean => true;

const EVERY_FEATURE: Feature[] = [picksRoutes({ allowed, file: null, picks: { deal: unused, prepare: unused, submit: unused } })];

export async function contractFiles(): Promise<{ at: URL; text: string }[]> {
  const document = await createApi({ features: EVERY_FEATURE, log: unused }).document();
  const text = `${JSON.stringify(document, null, 2)}\n`;
  const types = astToString(await openapiTS(text));
  return [
    { at: DOCUMENT, text },
    { at: SITE_TYPES, text: types },
  ];
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  for (const { at, text } of await contractFiles()) fs.writeFileSync(at, text);
}
