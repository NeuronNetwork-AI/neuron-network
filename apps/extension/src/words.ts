import type { WhyNotPage } from "../../../packages/private-question/page/index.ts";

export type Problem = WhyNotPage | "worker" | "unreachable";

export const WORDS: Readonly<Record<Problem, { readonly title: string; readonly text: string }>> = {
  "not-approved": {
    title: "This isn't an approved page",
    text: "The private page the site sent doesn't match any approved one. It may have been changed to read what you type, so it wasn't opened.",
  },
  "other-version": {
    title: "This page isn't in use yet, or any more",
    text: "The private page the site sent was approved for another version of the rules than the one the site is on, so it wasn't opened.",
  },
  removed: {
    title: "This page was removed",
    text: "The private page the site sent was taken off the approved list, so it wasn't opened.",
  },
  worker: {
    title: "Something sits between you and the page",
    text: "The site put a program in your browser that can change the private page after it was checked, so the page was closed. Clearing this site's data in your browser's settings removes the program.",
  },
  unreachable: {
    title: "The page couldn't be checked",
    text: "The site didn't send its private page. Check your connection, then try again.",
  },
};
