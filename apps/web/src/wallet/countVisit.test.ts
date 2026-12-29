import { expect, test, vi } from "vite-plus/test";
import { countVisit } from "./countVisit.ts";

function openAt(protocol: string): string[] {
  const sent: string[] = [];
  vi.stubGlobal("location", { protocol });
  vi.stubGlobal("navigator", { sendBeacon: (path: string) => sent.push(path) });
  return sent;
}

test("connecting on the published site is counted without saying which wallet", () => {
  const sent = openAt("https:");

  countVisit("wallet");

  expect(sent).toEqual(["/hit/wallet"]);
});

test("a copy of the site on one's own machine counts nothing", () => {
  const sent = openAt("http:");

  countVisit("share");

  expect(sent).toEqual([]);
});
