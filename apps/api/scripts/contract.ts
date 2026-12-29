import openapiTS, { astToString } from "openapi-typescript";
import fs from "node:fs";
import { documentOf } from "../contract/index.ts";
import { everyFeature } from "../web/index.ts";
import type { WebParts } from "../web/index.ts";

export const DOCUMENT = new URL("../contract/openapi.json", import.meta.url);
export const SITE_TYPES = new URL("../../site/api-types.d.ts", import.meta.url);

const unused = (): never => {
  throw new Error("The contract is written without answering a request");
};

const EVERYTHING_OPEN: WebParts = {
  allowed: unused,
  chat: { chats: { info: unused, send: unused, watch: unused }, refusedByGate: (_error): _error is never => unused() },
  explorer: { explorer: { answer: unused, cost: unused }, info: unused, notices: null, log: unused },
  models: { nodeUrl: unused, lane: true, list: unused },
  picks: { file: null, picks: { deal: unused, prepare: unused, submit: unused } },
  operators: {
    nodeUrl: unused,
    lane: true,
    lists: null,
    startedAt: 0,
    lastAsked: null,
    reports: { file: unused, take: unused, list: unused, pending: unused, info: unused },
    lending: { prepareLink: unused, mine: unused, signIns: { prepare: unused, signIn: unused, walletOf: unused, signOut: unused } },
  },
  story: { files: { asks: null, story: null, pages: null }, asks: { prepare: unused, submit: unused }, feed: { follow: unused, keepOpen: () => {} }, hello: unused },
  profile: { file: null, site: "", profiles: { prepare: unused, submit: unused, get: unused, page: unused, card: unused } },
  privateQuestions: { desk: null },
  walletGate: { holders: { prepare: unused, signIn: unused } },
};

export async function contractFiles(): Promise<{ at: URL; text: string }[]> {
  const text = `${JSON.stringify(await documentOf(everyFeature(EVERYTHING_OPEN)), null, 2)}\n`;
  const types = astToString(await openapiTS(text));
  return [
    { at: DOCUMENT, text },
    { at: SITE_TYPES, text: types },
  ];
}

if (process.argv[1] === import.meta.filename) {
  for (const { at, text } of await contractFiles()) fs.writeFileSync(at, text);
}
