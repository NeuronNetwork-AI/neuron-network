import { checkPage } from "../../private-question/page/index.ts";
import type { PageRules, WhyNotPage } from "../../private-question/page/index.ts";
import { LaneError } from "../errors.ts";
import { explaining } from "./errors.ts";

export type PrivatePageOptions = { readonly site: string; readonly rules: PageRules; readonly version: number };
export type PrivatePage = { readonly html: string; readonly policy: string; readonly fingerprint: string };

const REFUSED: Readonly<Record<WhyNotPage, string>> = {
  "not-approved": "The private page isn't one that was approved, so it may have been changed. Don't type anything into it.",
  "other-version": "The private page is approved, but not in the version of the rules this app is on.",
  removed: "This version of the private page was removed. No app should show it.",
};

export function readPrivatePage({ site, rules, version }: PrivatePageOptions): Promise<PrivatePage> {
  return explaining(async () => {
    const page = await checkPage({ url: new URL("/private/", site).href, rules, version });
    if (page.verdict !== "approved") throw new LaneError("page-not-approved", REFUSED[page.verdict]);
    const { html, policy, fingerprint } = page;
    return { html, policy, fingerprint };
  });
}
