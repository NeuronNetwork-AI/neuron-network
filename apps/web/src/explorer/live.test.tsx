// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { fakeNode } from "./testing/fakeNode.ts";
import { liveInfo, QUIET_CHAIN } from "./testing/liveNode.ts";
import { openExplorer } from "./testing/openExplorer.tsx";

const REFRESH_MS = 3000;

const passes = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function openLive(slots: () => number) {
  vi.useFakeTimers();
  const methods = { ...QUIET_CHAIN, getSlot: slots };
  openExplorer("?network=live", fakeNode({ methods, info: liveInfo() }));
  await passes(100);
}

test("a live chain with no lines yet says the first is coming", async () => {
  await openLive(() => 1);

  expect(screen.getByText("The first line on this chain is about to be written.")).toBeDefined();
  expect(screen.getByText("The first line on this chain is being written.")).toBeDefined();
  expect(screen.getByText("No blocks yet.")).toBeDefined();
});

test("the connection line counts the seconds since the last update", async () => {
  vi.useFakeTimers();
  const methods = QUIET_CHAIN;
  openExplorer("?network=live", fakeNode({ methods, info: liveInfo() }));
  await passes(100);

  expect(screen.getByText("Live · updated 0s ago")).toBeDefined();
  await passes(2000);
  expect(screen.getByText("Live · updated 2s ago")).toBeDefined();
});

test("a refresh reads again and keeps what the reader typed, opened and focused", async () => {
  let slot = 40;
  await openLive(() => slot);
  const field = screen.getByRole("searchbox");
  fireEvent.change(field, { target: { value: "half typed" } });
  const glossary = screen.getByText("How to read this explorer").closest("details");
  if (glossary) glossary.open = true;
  const card = screen.getByRole("link", { name: /Lily/ });
  card.focus();
  slot = 41;

  await passes(5000 + REFRESH_MS);

  expect(screen.getByText("Latest block").nextElementSibling?.textContent).toContain("41");
  expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("half typed");
  expect(glossary?.open).toBe(true);
  expect(document.activeElement).toBe(card);
});

test("a hidden tab is not refreshed", async () => {
  let asked = 0;
  await openLive(() => {
    asked += 1;
    return 40;
  });
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);

  await passes(30_000);

  expect(asked).toBe(1);
  vi.restoreAllMocks();
});

test("a slow answer for a page the reader has left is dropped", async () => {
  vi.useFakeTimers();
  const node = fakeNode({ methods: { getBlock: null, getTransaction: null } });
  openExplorer("?network=devnet#/block/9", async (url, request) => {
    const isBlock = typeof request?.body === "string" && request.body.includes("getBlock");
    if (isBlock) await new Promise((resolve) => setTimeout(resolve, 1000));
    return node(url, request);
  });
  await passes(100);

  history.replaceState(null, "", "#/tx/not-a-signature");
  await act(async () => window.dispatchEvent(new HashChangeEvent("hashchange")));
  await passes(2000);

  expect(screen.getByText("That isn't a valid transaction signature.")).toBeDefined();
  expect(screen.queryByText("There's no block 9 on Solana devnet.")).toBeNull();
});
