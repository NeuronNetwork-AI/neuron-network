import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { box, button, check, openCheckup, report, sendingWallet } from "./checkupPage.testing.tsx";
import { OWNER } from "./transactions.testing.ts";

const NOT_AN_ADDRESS =
  "That isn't a Solana address. An address is 32 to 44 letters and numbers, with no 0, O, I or l.";
const NO_ANSWER = "The check-up didn't answer. Try again in a moment.";
const HOSTILE = '<img src=x onerror="alert(1)">';
const status = () => within(screen.getByRole("main")).getByRole("status");
const mine = () => button(/the wallet you have connected/);

test.for([
  ["an empty box", "   ", "Paste a Solana address first."],
  ["31 characters", "1".repeat(31), NOT_AN_ADDRESS],
  ["text holding markup", HOSTILE, NOT_AN_ADDRESS],
])("%s is not sent and the box is focused", async ([, typed, why]) => {
  const { asked } = openCheckup();

  await check(typed);

  expect([status().textContent, asked, document.activeElement]).toEqual([why, [], box()]);
});

test("the address travels in the request's body and never in its path", async () => {
  const { asked } = openCheckup();

  await check(`  ${OWNER}  `);

  expect(asked).toEqual([{ url: "/checkup/scan", body: `{"address":"${OWNER}"}` }]);
});

test("a whole address pasted into an empty box is checked at once", async () => {
  const { asked } = openCheckup();
  await userEvent.click(box());

  await userEvent.paste(` ${OWNER}\n`);

  await screen.findByRole("heading", { name: "Nothing wrong found" });
  expect([asked.length, box()]).toEqual([1, expect.objectContaining({ value: OWNER })]);
});

test("an address pasted after other text is only typed in", async () => {
  const { asked } = openCheckup();
  await userEvent.type(box(), "x");

  await userEvent.paste(OWNER);

  expect([asked, box()]).toEqual([[], expect.objectContaining({ value: `x${OWNER}` })]);
});

test("the button cannot be pressed again while the address is being read", async () => {
  const { asked } = openCheckup({ scan: () => new Promise<Response>(() => undefined) });

  await check();
  await userEvent.click(button("Check"));
  await userEvent.type(box(), "{Enter}");

  expect([asked.length, button("Check").hasAttribute("disabled")]).toEqual([1, true]);
  expect(status().textContent).toBe("Reading the last 500 transactions…");
});

test.for<[string, FakeAnswer, string]>([
  ["the server's own reason", answer(429, { error: "Too many checks." }), "Too many checks."],
  ["an answer that isn't JSON", () => new Response("<html>"), NO_ANSWER],
  ["a server that can't be reached", () => Promise.reject(new TypeError("down")), NO_ANSWER],
  ["a failure with no reason", answer(500, {}), NO_ANSWER],
  ["a reason that is not text", answer(500, { error: { a: 1 } }), NO_ANSWER],
  ["an answer of no known shape", answer(200, []), NO_ANSWER],
  ["a report missing its findings", answer(200, { kind: "wallet" }), NO_ANSWER],
  [
    "a fake with no amount",
    answer(200, report({ fakes: [{ fake: "a", imitates: "b" }] })),
    NO_ANSWER,
  ],
  ["a server's reason holding markup", answer(500, { error: HOSTILE }), HOSTILE],
])("%s is said, and the box keeps the address", async ([, scan, why]) => {
  openCheckup({ scan });

  await check();

  await waitFor(() => expect(status().textContent).toBe(why));
  expect([button("Check").hasAttribute("disabled"), box()]).toEqual([
    false,
    expect.objectContaining({ value: OWNER }),
  ]);
  expect(document.querySelector('img[src="x"]')).toBeNull();
});

test("the connected wallet's address is offered and checked", async () => {
  const { asked } = openCheckup({}, sendingWallet());

  await userEvent.click(mine());

  await screen.findByRole("heading", { name: "Nothing wrong found" });
  expect([asked.length, box()]).toEqual([1, expect.objectContaining({ value: OWNER })]);
  expect(mine().textContent).toBe("Check So11…1112, the wallet you have connected");
});

test("with no wallet the reader is told where to get one", async () => {
  openCheckup();

  await userEvent.click(mine());

  const link = await screen.findByRole("link", { name: "Phantom" });
  expect(link.parentElement?.textContent).toBe(
    "This browser has no Solana wallet. Install one, such as Phantom, then reload this page.",
  );
});

test("with two wallets the reader picks one, the first focused", async () => {
  openCheckup({}, sendingWallet(), sendingWallet({ name: HOSTILE }));

  await userEvent.click(mine());

  expect(document.activeElement).toBe(await screen.findByRole("button", { name: "Testwallet" }));
  await userEvent.click(button(HOSTILE));
  await screen.findByRole("heading", { name: "Nothing wrong found" });
});
