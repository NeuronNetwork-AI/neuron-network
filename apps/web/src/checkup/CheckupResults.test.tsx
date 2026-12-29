import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import { approval, box, button, check, openCheckup, report } from "./checkupPage.testing.tsx";
import { CLOCK, OWNER, RENT, VOTE } from "./transactions.testing.ts";

const HOSTILE = '<img src=x onerror="alert(1)">';
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const fake = (n: number) => ({
  imitates: `real${n}`.padEnd(32, "x"),
  fake: `fake${n}`.padEnd(32, "y"),
  ends: "start",
  dust: { asset: "SOL", amount: "1", decimals: 9 },
  firstAt: 1_000_000,
  times: 1,
  sig: `s${n}`,
  after: null,
  real: null,
});
const loss = {
  fake: VOTE,
  imitates: RENT,
  ends: "both",
  at: 1_000_000,
  asset: "SOL",
  amount: "12500000000",
  decimals: 9,
  sig: "lost/1",
  dustFirst: true,
  real: { paid: 2, got: 1, last: 993_600 },
};
const handover = (changes: object = {}) => ({
  type: "owner",
  to: RENT,
  time: 1_000_000,
  sig: "h",
  mint: CLOCK,
  mineAgain: false,
  ...changes,
});
const closer = { mint: OWNER, closer: RENT, native: true, lamports: "3500000000" };

async function scanned(changes: object = {}) {
  const page = openCheckup({ scan: answer(200, report(changes)) });
  await check();
  return page;
}

const said = (words: string) =>
  screen.getByText((_, element) => element?.textContent === words && element.tagName !== "DIV");

test("a wallet with nothing wrong says so, counts every transaction and takes focus", async () => {
  await scanned();

  const found = await heading("Nothing wrong found");

  expect(document.activeElement).toBe(found);
  said("From all 3 transactions, Jan 12, 1970 to Jan 24, 1970.");
  await heading("How to stay clear of poisoning");
});

test("a wallet with no history says it has no transactions yet", async () => {
  await scanned({ kind: "empty", history: { read: 0 } });

  expect(await screen.findByText("This address has no transactions yet.")).toBeTruthy();
});

test("a longer history says only the last ones were read", async () => {
  await scanned({ history: { read: 500, all: false, from: 993_600, to: 2_030_400 } });

  await screen.findByText("From the last 500 transactions, Jan 12, 1970 to Jan 24, 1970.");
});

test("the summary counts every kind of finding in one sentence", async () => {
  await scanned({
    kind: "handed",
    owner: RENT,
    losses: [loss],
    delegates: [approval()],
    fakeCount: 2_000,
    handovers: [handover(), handover()],
  });

  await heading(
    "The wallet was handed to a program, 1 payment to a fake, 1 open permission, 2,000 fake addresses and 2 token accounts handed over",
  );
  await heading("This wallet was handed to a program");
});

test("a payment to a fake says how much, when, and links the transaction", async () => {
  await scanned({ losses: [loss] });

  await heading("You sent 12.5 SOL to a fake address on Jan 12, 1970");
  said(
    "It looks like an address you've paid twice. It had sent you a tiny amount first, so it was in your history. A payment on Solana can't be taken back.",
  );
  said("You paid it twice and it paid you once, last on Jan 12, 1970");
  const link = screen.getByRole("link", { name: "View the transaction" });
  expect(link.getAttribute("href")).toBe("https://explorer.solana.com/tx/lost%2F1");
});

test("closers are listed, and the summary above them still finds nothing wrong", async () => {
  await scanned({ closers: [closer] });

  await heading("Someone else can close your token accounts");
  said(
    "Sysv…1111 can close your wrapped SOL account and take the 3.5 SOL in it. Move what's in it to another account of yours.",
  );
  await heading("Nothing wrong found");
  expect(screen.queryByRole("heading", { name: "How to stay clear of poisoning" })).toBeNull();
});

test("token accounts handed over are grouped by who took them and the day", async () => {
  await scanned({
    handovers: [handover(), handover({ mineAgain: true }), handover({ to: CLOCK })],
  });

  await heading("Token accounts you handed over");
  said("Jan 12, 1970, 2 token accounts to Sysv…1111");
  said("Sysv…1111. 1 of them is yours again now, empty. View the transaction ↗");
});

test("a token's mint is not treated as a wallet", async () => {
  await scanned({ kind: "mint" });

  await heading("That address isn't a wallet");
  said(
    "It's a token's mint. The check-up reads wallets: paste the address you send from and receive at.",
  );
  expect(screen.queryByRole("link", { name: "Share on X" })).toBeNull();
});

test("markup in a token's symbol and in addresses is shown as text", async () => {
  await scanned({
    tokens: { [RENT]: { symbol: HOSTILE } },
    delegates: [approval({ delegate: HOSTILE })],
    losses: [{ ...loss, fake: HOSTILE, asset: HOSTILE }],
  });

  await heading("Someone else can move your tokens");

  expect(screen.getByText(HOSTILE, { selector: "b" })).toBeTruthy();
  expect(document.querySelector('img[src="x"]')).toBeNull();
});

test("five real addresses are shown and the rest wait behind a button", async () => {
  await scanned({ fakes: [1, 2, 3, 4, 5, 6, 7].map(fake), fakeCount: 9, strangers: 1 });
  await heading("Never copy these addresses");
  expect(screen.getAllByRole("term")).toHaveLength(10);
  said("Another 2 aren't listed here. These 7 are the closest copies, newest first.");
  said(
    "1 other address sent you tiny amounts without looking like one you use. Amounts like these are usually advertising, and you can ignore them.",
  );

  await userEvent.click(button("Show 2 more fakes"));

  expect(screen.getAllByRole("term")).toHaveLength(14);
  expect(screen.queryByRole("button", { name: /Show/ })).toBeNull();
});

test("unticking every permission leaves nothing to remove", async () => {
  await scanned({ delegates: [approval()] });

  await userEvent.click(await screen.findByRole("checkbox"));

  expect(button("Pick a permission to remove").hasAttribute("disabled")).toBe(true);
});

test("a token account offers to check the wallet that holds it", async () => {
  const { asked } = openCheckup({ scan: answer(200, { kind: "token-account", wallet: OWNER }) });
  await check(VOTE);

  await userEvent.click(await screen.findByRole("button", { name: "Check So11…1112" }));

  expect([asked.length, box()]).toEqual([2, expect.objectContaining({ value: OWNER })]);
});

test("sharing says only how many fakes were found", async () => {
  await scanned({ fakeCount: 2 });

  const link = await screen.findByRole("link", { name: "Share on X" });

  expect(link.getAttribute("href")).toBe(
    "https://x.com/intent/post?text=I%20checked%20my%20Solana%20wallet%20for%20address%20poisoning%20and%20found%202%20fake%20addresses%20made%20to%20look%20like%20ones%20I%20pay.&url=https%3A%2F%2Fneuronnetwork.dev%2Fgo%2Fx%2Fcheckup%2F",
  );
});

test("checking another address empties the box and focuses it", async () => {
  await scanned();

  await userEvent.click(await screen.findByRole("button", { name: "Check another address" }));

  expect([document.activeElement, box()]).toEqual([box(), expect.objectContaining({ value: "" })]);
});
