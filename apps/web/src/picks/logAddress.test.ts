import { expect, test } from "vite-plus/test";
import { opensNewTab } from "./logAddress.ts";

test("a log on the page's own address opens in the same tab", () => {
  expect(opensNewTab("/feed/picks", "https://neuronnetwork.dev")).toBe(false);
  expect(opensNewTab("http://127.0.0.1:4174/feed/picks", "http://127.0.0.1:4174")).toBe(false);
});

test("a log on another address opens in a new tab", () => {
  expect(opensNewTab("http://127.0.0.1:4174/feed/picks", "http://127.0.0.1:4173")).toBe(true);
});
