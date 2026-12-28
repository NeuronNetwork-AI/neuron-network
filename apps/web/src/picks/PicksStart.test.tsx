import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import {
  dealing,
  down,
  line,
  openPicks,
  OPEN,
  press,
  pressWhenOpen,
} from "./picksPage.testing.tsx";

const UNANSWERED = "The server didn't answer, so picks can't start yet.";
const CLOSED = "Picks aren't open right now. You can still watch the story being written.";
const NOT_TAKEN = "Picks aren't being taken right now. Try again in a minute.";
const never: FakeAnswer = () => new Promise<Response>(() => undefined);

const startButton = (name = "Connect wallet") => screen.getByRole("button", { name });

test("the page says it is checking until the server answers", () => {
  openPicks({ answers: { info: never } });

  expect(screen.getByText("Checking whether picks are open…")).toBeTruthy();
  expect(startButton().hasAttribute("disabled")).toBe(true);
});

test.for([
  ["a server that can't be reached", down],
  ["a server that answers with an error", answer(500, {})],
  ["a server that answers something that isn't JSON", () => new Response("<html>")],
] as const)("%s offers to try again", async ([, info]) => {
  openPicks({ answers: { info } });

  expect(await screen.findByText(UNANSWERED)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(startButton().hasAttribute("disabled")).toBe(true);
});

test("a server that isn't taking picks says picks aren't open", async () => {
  openPicks({ answers: { info: answer(200, {}) } });

  expect(await screen.findByText(CLOSED)).toBeTruthy();
  expect(startButton().hasAttribute("disabled")).toBe(true);
});

test("trying again after the server answers opens picks", async () => {
  const replies = [answer(500, {}), answer(200, { picks: OPEN })];
  openPicks({ answers: { info: () => replies.shift()?.() ?? new Response() } });
  await screen.findByText(UNANSWERED);

  await press("Try again");

  expect(await screen.findByText("Readers have sent 3 sets of ten from 2 wallets.")).toBeTruthy();
  expect(startButton().hasAttribute("disabled")).toBe(false);
});

test("one set from one wallet is written in the singular", async () => {
  openPicks({ answers: { info: answer(200, { picks: { sheets: 1, wallets: 1 } }) } });

  expect(await screen.findByText("Readers have sent 1 set of ten from 1 wallet.")).toBeTruthy();
});

test("a browser with no wallet is pointed at Phantom", async () => {
  openPicks({ wallets: [] });

  await pressWhenOpen();

  const link = screen.getByRole("link", { name: "Phantom" });
  expect(link.getAttribute("href")).toBe("https://phantom.app/download");
  expect(link.getAttribute("target")).toBe("_blank");
});

test("a phone with no wallet is offered this page inside Phantom", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  openPicks({ wallets: [] });

  await pressWhenOpen();

  const link = screen.getByRole("link", { name: "Open this page in Phantom" });
  expect(link.getAttribute("href")).toBe(
    "https://phantom.app/ul/browse/http%3A%2F%2Flocalhost%3A3000%2F?ref=http%3A%2F%2Flocalhost%3A3000",
  );
});

test("two wallets ask which to pick with, and the one chosen is dealt lines", async () => {
  openPicks({ wallets: [fakeWallet(), fakeWallet({ name: "Other" })] });
  await pressWhenOpen();
  expect(screen.getByText("Choose the wallet to pick with.")).toBeTruthy();

  await press("Other");

  expect(await screen.findByRole("heading", { name: "Line 1 of 2" })).toBeTruthy();
});

test("a wallet that doesn't connect shares nothing", async () => {
  const { posted } = openPicks({ wallets: [fakeWallet({ refuses: true })] });

  await pressWhenOpen();

  expect(await screen.findByText("The wallet didn't connect. Nothing was shared.")).toBeTruthy();
  expect(posted).toEqual([]);
});

test("lines are asked for with the connected wallet's address", async () => {
  const { posted } = openPicks();

  await pressWhenOpen();

  await screen.findByRole("heading", { name: "Line 1 of 2" });
  expect(posted).toEqual([{ wallet: "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz" }]);
});

test("the start button can't be pressed again while the lines are on their way", async () => {
  openPicks({ answers: { deal: never } });

  await pressWhenOpen();

  expect(screen.getByText("Getting ten lines…")).toBeTruthy();
  expect(startButton().hasAttribute("disabled")).toBe(true);
});

test.for([
  ["lines that can't be fetched", down, NOT_TAKEN],
  ["lines answered with something that isn't JSON", () => new Response("<html>"), NOT_TAKEN],
  ["an answer with no lines and no reason", answer(200, {}), NOT_TAKEN],
  ["an answer of nothing at all", answer(200, null), NOT_TAKEN],
  ["a line without its words", dealing(line(1, { line: null })), NOT_TAKEN],
  ["a refusal with a reason", answer(429, { message: "You've read a lot." }), "You've read a lot."],
] as const)("%s leaves the reader at the start with a reason", async ([, deal, reason]) => {
  openPicks({ answers: { deal } });

  await pressWhenOpen();

  expect(await screen.findByText(reason)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "How it works" })).toBeTruthy();
  expect(startButton("Read ten lines").hasAttribute("disabled")).toBe(false);
});

test("a wallet connected from the header is the page's wallet too", async () => {
  openPicks();
  await screen.findByText(/Signing is free/);

  await press("Connect wallet to Neuron Network");

  expect(await screen.findByText("Picking as 7xKp…3fQz.")).toBeTruthy();
  expect(startButton("Read ten lines")).toBeTruthy();
});

test("a wallet from an earlier visit is picked up without a prompt", async () => {
  localStorage.setItem("neuron.wallet", "Testwallet");
  localStorage.setItem("neuron.wallet.address", WALLET_ADDRESS);
  const returning = fakeWallet();

  openPicks({ wallets: [returning] });

  expect(await screen.findByText("Picking as 7xKp…3fQz.")).toBeTruthy();
  expect(returning.asked).toEqual(["silent"]);
});

test("disconnecting forgets the wallet and asks to connect again", async () => {
  openPicks();
  await screen.findByText(/Signing is free/);
  await press("Connect wallet to Neuron Network");

  await userEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));

  expect(startButton()).toBeTruthy();
  expect(localStorage).toHaveLength(0);
});
