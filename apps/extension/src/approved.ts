import type { PageRules } from "../../../packages/private-question/page/index.ts";

export type Listed = { readonly site: string; readonly version: number; readonly versions: Readonly<Record<string, readonly string[]>>; readonly removed: readonly string[] };
export type Approved = { readonly site: string; readonly version: number; readonly rules: PageRules };

export function approvedIn({ site, version, versions, removed }: Listed): Approved {
  const pages = Object.entries(versions).map(([number, fingerprints]): [number, Set<string>] => [Number(number), new Set(fingerprints)]);
  return { site, version, rules: { versions: new Map(pages), removed: new Set(removed) } };
}

export async function readApproved(): Promise<Approved> {
  const list = await fetch(chrome.runtime.getURL("approved.json"));
  return approvedIn(await list.json());
}
