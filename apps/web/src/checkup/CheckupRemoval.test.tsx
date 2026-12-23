import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import { approval, button, openCheckup, report, sendingWallet } from "./checkupPage.testing.tsx";
import type { Answers, SendingWallet } from "./checkupPage.testing.tsx";
import { TOKEN_2022 } from "./tokenPrograms.ts";
import { CLOCK, hexOf, ONE_REVOKE_HEX, OWNER, RENT, VOTE } from "./transactions.testing.ts";

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const said = () => document.querySelector("[aria-live].cu__fixout")?.textContent;
const NOT_YET_REMOVED =
  "Solana shows 0 of 1 removed so far. Check again in a minute. View the transaction ↗";
const one = answer(200, report({ delegates: [approval()] }));

beforeEach(() => {
  vi.useFakeTimers();
});

async function checked(answers: Answers, ...wallets: readonly SendingWallet[]) {
  const page = openCheckup({ scan: one, ...answers }, ...wallets);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: OWNER } });
  fireEvent.click(button("Check"));
  await later(10);
  return page;
}

async function removing(answers: Answers = {}, wallet = sendingWallet()) {
  const page = await checked(answers, wallet);
  fireEvent.click(button(/^Remove/));
  await later(10);
  return { ...page, sent: wallet.sent };
}

test("the wallet is handed exactly one Revoke, to be checked at confirmed", async () => {
  const { sent } = await removing();

  expect(sent.map(({ transaction }) => hexOf(transaction))).toEqual([ONE_REVOKE_HEX]);
  expect(sent.map(({ options }) => options)).toEqual([{ preflightCommitment: "confirmed" }]);
});

test("an unticked permission is left out of the transaction", async () => {
  const two = [approval(), approval({ account: CLOCK, program: TOKEN_2022 })];
  const wallet = sendingWallet();
  await checked({ scan: answer(200, report({ delegates: two })) }, wallet);
  fireEvent.click(screen.getAllByRole("checkbox")[1] ?? document.body);

  fireEvent.click(button("Remove 1 permission"));
  await later(10);

  expect(wallet.sent.map(({ transaction }) => hexOf(transaction))).toEqual([ONE_REVOKE_HEX]);
});

test("while the wallet is asked the button cannot be pressed again", async () => {
  const wallet = sendingWallet();
  const silent = { "solana:signAndSendTransaction": { signAndSendTransaction } };
  function signAndSendTransaction() {
    wallet.sent.push({ transaction: new Uint8Array(), options: null });
    return new Promise<never>(() => undefined);
  }
  await removing({}, { ...wallet, features: { ...wallet.features, ...silent } });

  fireEvent.click(button(/^Remove/));
  await later(10);

  expect([said(), wallet.sent.length]).toEqual(["Approve it in Testwallet.", 1]);
});

test("permissions Solana no longer shows are reported removed, with the transaction", async () => {
  await removing();

  await later(2_000);

  expect(said()).toBe("Done. 1 permission removed. View the transaction ↗");
  expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  expect(screen.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("heading", { name: "Nothing wrong found" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Permissions removed" })).toBeTruthy();
});

test("a permission still there after twenty reads is not called removed", async () => {
  const { asked } = await removing({ permissions: answer(200, { delegates: [approval()] }) });

  await later(41_000);

  expect(said()).toBe(NOT_YET_REMOVED);
  expect(asked.filter(({ url }) => url.endsWith("/permissions"))).toHaveLength(20);
});

test("an answer about permissions that can't be understood removes nothing", async () => {
  await removing({ permissions: answer(200, { delegates: [{}] }) });

  await later(41_000);

  expect(said()).toBe(NOT_YET_REMOVED);
});

test.for([
  ["User rejected the request", "You didn't approve it, so nothing was sent."],
  [
    "Blockhash not found",
    "The transaction waited too long and expired before it was sent. Nothing was removed. Try again.",
  ],
  ["no funds", "It didn't go through, and nothing was removed. The wallet said: no funds"],
  [
    "x".repeat(201),
    `It didn't go through, and nothing was removed. The wallet said: ${"x".repeat(200)}…`,
  ],
])("a wallet that says %s leaves the permission and the button", async ([refuses = "", words]) => {
  await removing({}, sendingWallet({ refuses }));

  expect([said(), button(/^Remove/).hasAttribute("disabled")]).toEqual([words, false]);
});

test.for([
  ["a wallet that can't send from a page", sendingWallet({ canSend: false }), "can't send"],
  [
    "another wallet than the one checked",
    sendingWallet({ address: VOTE }),
    "The connected wallet is Vote…1111. Only So11…1112 can remove its own permissions",
  ],
])("%s is not asked to sign", async ([, wallet, why]) => {
  if (typeof wallet === "string" || !wallet) throw new Error("no wallet in this case");

  const { sent, asked } = await removing({}, wallet);

  expect(said()).toContain(why);
  expect([sent, asked.length]).toEqual([[], 1]);
});

test.for<[string, object]>([
  ["a program that is not a token program", { program: RENT }],
  ["an account that is not an address", { account: "abc" }],
])("a server naming %s gets nothing to the wallet", async ([, changes]) => {
  const { sent } = await removing({
    scan: answer(200, report({ delegates: [approval(changes)] })),
  });

  expect(said()).toContain("It didn't go through");
  expect(sent).toEqual([]);
});

test("a blockhash that doesn't arrive gets nothing to the wallet", async () => {
  const { sent } = await removing({ blockhash: answer(200, {}) });

  expect([said(), sent]).toEqual([
    "It didn't go through, and nothing was removed. The wallet said: The check-up didn't answer. Try again in a moment.",
    [],
  ]);
});
