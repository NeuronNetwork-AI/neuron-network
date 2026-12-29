import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { fakeScreen } from "../testing/fakeScreen.ts";
import { WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { HELD } from "./testing/fakeTerminal.ts";
import { click, find, openTerminal, texts } from "./testing/openTerminal.tsx";

const TOGGLE = "button[aria-controls='side']";

const isExpanded = () => find(TOGGLE)?.getAttribute("aria-expanded");

test("one button hides the menu and brings it back, and the choice is kept", async () => {
  await openTerminal();
  expect(isExpanded()).toBe("true");

  await click(TOGGLE);
  expect(isExpanded()).toBe("false");
  expect(find(TOGGLE)?.getAttribute("aria-label")).toBe("Show the menu");
  expect(localStorage.getItem("neuron.cli.rail")).toBe("1");

  await click(TOGGLE);
  expect(isExpanded()).toBe("true");
  expect(localStorage.getItem("neuron.cli.rail")).toBe("0");
});

test("the menu leads to every page of the site", async () => {
  await openTerminal();

  const links = [...document.querySelectorAll("nav[aria-label='Pages'] a")];

  expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Home", "/"],
    ["Live story", "/story/"],
    ["Models", "/models/"],
    ["Explorer", "/explorer/"],
    ["Operators", "/operators/"],
    ["Check-up", "/checkup/"],
    ["Docs", "/docs/"],
    ["Roadmap", "/docs/roadmap/"],
    ["GitHub", "https://github.com/NeuronNetwork-AI"],
    ["pump.fun", "https://pump.fun/coin/9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump"],
  ]);
});

test("the bar at the top is the one on every other page", async () => {
  await openTerminal();

  const bar = within(screen.getByRole("navigation", { name: "Main" }));

  expect(bar.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    "/terminal/",
    "/story/",
    "/models/",
    "/explorer/",
    "/operators/",
    "/checkup/",
    "/docs/",
    "/docs/roadmap/",
    "https://github.com/NeuronNetwork-AI",
    "https://pump.fun/coin/9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump",
  ]);
});

test("a menu that was hidden last time starts hidden", async () => {
  await openTerminal({ local: { "neuron.cli.rail": "1" } });

  expect(isExpanded()).toBe("false");
});

test("on a phone the menu starts closed, covers the page, and Escape closes it", async () => {
  vi.stubGlobal("matchMedia", fakeScreen(true));
  await openTerminal();
  expect(isExpanded()).toBe("false");

  await click(TOGGLE);
  expect(isExpanded()).toBe("true");
  expect(find("#main")?.hasAttribute("inert")).toBe(true);

  await act(async () => void fireEvent.keyDown(document, { key: "Escape" }));
  expect(isExpanded()).toBe("false");
  expect(document.activeElement).toBe(find(TOGGLE));
  expect(localStorage.getItem("neuron.cli.rail")).toBe("0");
});

test("without a wallet, the menu offers to connect one and says what for", async () => {
  await openTerminal({ models: [HELD] });

  expect(texts(".side__wallet > *")).toEqual([
    "Connect wallet",
    "NEURON holders can talk to our larger models.",
  ]);
});

test("a wallet that holds NEURON is named in the menu and can be disconnected", async () => {
  const pass = { pass: "secret-1", wallet: WALLET_ADDRESS, until: 4_102_444_800_000, minUsd: 50 };
  await openTerminal({ models: [HELD], tab: { "neuron.cli.pass": JSON.stringify(pass) } });
  expect(find(".side__wallet")?.textContent).toContain("Holds at least $50 of NEURON");

  await click(".side__wallet button");

  expect(sessionStorage.getItem("neuron.cli.pass")).toBeNull();
});
