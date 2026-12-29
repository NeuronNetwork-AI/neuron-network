import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { renderPage } from "../testing/renderPage.tsx";
import { ConnectButton } from "./ConnectButton.tsx";
import type { StandardWallet } from "./standardWallet.ts";

const REMEMBERED = { "neuron.wallet": "Testwallet", "neuron.wallet.address": WALLET_ADDRESS };
const MARKUP_NAME = '<img src=x onerror="alert(1)">';

function openWith(...wallets: readonly StandardWallet[]) {
  const { wallet } = renderPage(<ConnectButton />);
  announceWallets(...wallets);
  return wallet;
}

function remember(entries: Readonly<Record<string, string>>): void {
  Object.entries(entries).forEach(([key, value]) => localStorage.setItem(key, value));
}

const pressConnect = () =>
  userEvent.click(screen.getByRole("button", { name: "Connect wallet to Neuron Network" }));
const profileLink = () => screen.findByRole("link", { name: "Your profile, wallet 7xKp…3fQz" });

test("a browser with no wallet is pointed at Phantom", async () => {
  openWith();

  await pressConnect();

  const link = screen.getByRole("link", { name: "Phantom" });
  expect(link.getAttribute("href")).toBe("https://phantom.app/download");
});

test("a phone with no wallet is offered this page inside Phantom", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  openWith();

  await pressConnect();

  const link = screen.getByRole("link", { name: "Open this page in Phantom" });
  expect(link.getAttribute("href")).toBe(
    "https://phantom.app/ul/browse/http%3A%2F%2Flocalhost%3A3000%2F?ref=http%3A%2F%2Flocalhost%3A3000",
  );
});

test("the only wallet connects at a press and the button leads to the profile", async () => {
  openWith(fakeWallet());

  await pressConnect();

  expect((await profileLink()).getAttribute("href")).toBe("/profile/");
  expect(localStorage.getItem("neuron.wallet")).toBe("Testwallet");
});

test("a wallet that refuses is reported and nothing is remembered", async () => {
  openWith(fakeWallet({ refuses: true }));

  await pressConnect();

  expect(await screen.findByText("The wallet didn't connect. Nothing was shared.")).toBeTruthy();
  expect(localStorage.getItem("neuron.wallet")).toBeNull();
});

test("two wallets ask the reader to pick, with a name holding markup shown as text", async () => {
  openWith(fakeWallet(), fakeWallet({ name: MARKUP_NAME, icon: "https://evil.test/i.png" }));

  await pressConnect();

  expect(screen.getByRole("button", { name: "Testwallet" })).toBe(document.activeElement);
  expect(screen.getByRole("button", { name: MARKUP_NAME }).childElementCount).toBe(0);
});

test("Escape puts the list of wallets away and returns to the button", async () => {
  openWith(fakeWallet(), fakeWallet({ name: "Other" }));
  await pressConnect();

  await userEvent.keyboard("{Escape}");

  expect(screen.queryByRole("button", { name: "Other" })).toBeNull();
  expect(screen.getByRole("button", { name: "Connect wallet to Neuron Network" })).toBe(
    document.activeElement,
  );
});

test("a remembered wallet connects again without prompting the reader", async () => {
  remember(REMEMBERED);
  const returning = fakeWallet();

  const session = openWith(returning);

  await vi.waitFor(() => expect(session.current()?.address).toBe(WALLET_ADDRESS));
  expect(returning.asked).toEqual(["silent"]);
});

test("the address of a remembered wallet shows while it connects again", async () => {
  remember(REMEMBERED);

  openWith();

  expect(await profileLink()).toBeTruthy();
});

test("a remembered wallet that is gone leaves the button saying Connect", async () => {
  vi.useFakeTimers();
  remember(REMEMBERED);
  openWith();

  await act(() => vi.advanceTimersByTimeAsync(1_200));

  expect(screen.getByRole("button", { name: "Connect wallet to Neuron Network" })).toBeTruthy();
  expect(localStorage.getItem("neuron.wallet.address")).toBeNull();
});

test("a saved address that isn't an address is never shown", () => {
  remember({ ...REMEMBERED, "neuron.wallet.address": "<img onerror=x>" });

  openWith();

  expect(screen.getByRole("button").textContent).toBe("Connect wallet");
});

test("forgetting removes the wallet's name and address from the device", async () => {
  const session = openWith(fakeWallet());
  await pressConnect();
  await profileLink();

  act(() => session.forget());

  expect(screen.getByRole("button").textContent).toBe("Connect wallet");
  expect(localStorage).toHaveLength(0);
});
