import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import {
  connectHere,
  isShown,
  openOwn,
  openProfile,
  OTHER_ADDRESS,
  record,
} from "./openProfile.tsx";

const HOSTILE = '<img src=x onerror="alert(1)">';
const START_NOTE = "Connecting a Solana wallet is free and moves no funds.";
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const remember = () => {
  localStorage.setItem("neuron.wallet", "Testwallet");
  localStorage.setItem("neuron.wallet.address", WALLET_ADDRESS);
};

test("a browser with no wallet is pointed at Phantom", async () => {
  openProfile();

  await connectHere();

  const link = screen.getByRole("link", { name: "Phantom" });
  expect(link.getAttribute("href")).toBe("https://phantom.app/download");
  expect(link.closest("p")?.textContent).toBe(
    "This browser has no Solana wallet. Phantom is a free one. Install it, then reload this page.",
  );
});

test("a phone with no wallet is offered this page inside Phantom", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  openProfile();

  await connectHere();

  const link = screen.getByRole("link", { name: "Open this page in Phantom" });
  expect(link.getAttribute("href")).toBe(
    "https://phantom.app/ul/browse/http%3A%2F%2Flocalhost%3A3000%2Fprofile%2F?ref=http%3A%2F%2Flocalhost%3A3000",
  );
});

test("a wallet that refuses to connect is reported", async () => {
  openProfile({ wallets: [fakeWallet({ refuses: true })] });

  await connectHere();

  const note = "The wallet didn't connect. Nothing was shared.";
  expect(await screen.findByText(note)).toBeTruthy();
});

test("two wallets are listed to pick from, with markup in a name shown as text", async () => {
  openProfile({ wallets: [fakeWallet(), fakeWallet({ name: HOSTILE })] });

  await connectHere();

  expect(screen.getByText("Pick the wallet to use.")).toBeTruthy();
  expect(screen.getByRole("button", { name: HOSTILE }).childElementCount).toBe(0);
});

test("the picked wallet's profile is shown", async () => {
  openProfile({ wallets: [fakeWallet(), fakeWallet({ name: "Other" })] });
  await connectHere();

  await userEvent.click(screen.getByRole("button", { name: "Other" }));

  expect(await screen.findByRole("heading", { name: "Sam" })).toBeTruthy();
});

test("disconnecting puts the reader's profile away and returns to the button", async () => {
  await openOwn();

  await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));

  expect(screen.queryByRole("heading", { name: "Sam" })).toBeNull();
  expect(screen.getByRole("button", { name: "Connect wallet" })).toBe(document.activeElement);
  expect(screen.getByText(START_NOTE)).toBeTruthy();
  expect(localStorage.getItem("neuron.wallet")).toBeNull();
});

test("a remembered wallet's own profile opens by itself", async () => {
  remember();

  openProfile({ wallets: [fakeWallet()] });

  expect(await screen.findByRole("heading", { name: "Sam" })).toBeTruthy();
});

test("a remembered wallet that never comes back leaves the start of the page", async () => {
  vi.useFakeTimers();
  remember();
  const silent = fakeWallet();
  silent.features["standard:connect"].connect = () => new Promise(() => undefined);
  openProfile({ wallets: [silent] });
  await act(() => vi.advanceTimersByTimeAsync(9_999));
  expect(isShown("Loading the profile…")).toBe(true);

  await act(() => vi.advanceTimersByTimeAsync(1));

  expect(screen.getByRole("heading", { name: "What a profile holds" })).toBeTruthy();
});

test("one's own link is titled as one's own before the wallet is back", () => {
  remember();

  openProfile({ search: `?wallet=${WALLET_ADDRESS}` });

  expect(title()).toBe("Your profile");
});

test("one's own link opens as one's own once the wallet is back", async () => {
  remember();

  openProfile({ search: `?wallet=${WALLET_ADDRESS}`, wallets: [fakeWallet()] });

  expect(await screen.findByRole("textbox", { name: "Display name" })).toBeTruthy();
  expect(title()).toBe("Your profile");
});

test("disconnecting on one's own link leaves the profile as anyone sees it", async () => {
  remember();
  openProfile({ search: `?wallet=${WALLET_ADDRESS}`, wallets: [fakeWallet()] });

  await userEvent.click(await screen.findByRole("button", { name: "Disconnect" }));

  expect(screen.getByRole("heading", { name: "Sam" })).toBeTruthy();
  expect(title()).toBe("Reader profile");
  expect(screen.queryByRole("textbox", { name: "Display name" })).toBeNull();
});

test("a wallet with no profile of its own is offered to make one", async () => {
  openProfile({ wallets: [fakeWallet()], reads: [answer(200, { none: true })] });

  await connectHere();

  const text = "This wallet has no profile yet. It starts when you make your character.";
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Put your character in the story" })).toBeTruthy();
});

test("a wallet connected from the header while reading another profile changes nothing", async () => {
  const reads = [answer(200, record({ wallet: OTHER_ADDRESS }))];
  openProfile({ search: `?wallet=${OTHER_ADDRESS}`, reads });
  announceWallets(fakeWallet());

  await userEvent.click(screen.getByRole("button", { name: "Connect wallet to Neuron Network" }));

  await screen.findByRole("link", { name: "Your profile, wallet 7xKp…3fQz" });
  expect(title()).toBe("Reader profile");
  expect(screen.queryByRole("textbox", { name: "Display name" })).toBeNull();
});

test("a wallet connected from the header opens its profile", async () => {
  openProfile({ wallets: [fakeWallet()] });

  await userEvent.click(screen.getByRole("button", { name: "Connect wallet to Neuron Network" }));

  expect(await screen.findByRole("heading", { name: "Sam" })).toBeTruthy();
});
