import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { fakeWallet } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import { dealing, line, markAll, openPicks, press } from "./picksPage.testing.tsx";
import { pressWhenOpen, startReading } from "./picksPage.testing.tsx";
import type { Answers } from "./picksPage.testing.tsx";

const HOSTILE = '<img src=x onerror="alert(1)">';
const images = () => document.querySelectorAll('img[src="x"]').length;
const speaker = { name: HOSTILE, line: HOSTILE };

test("markup in the line's speaker, words, question and exact words is shown as text", async () => {
  const hostile = line(1, { ...speaker, question: HOSTILE, exact: HOSTILE });

  await startReading({ answers: { deal: dealing(hostile) } });

  expect(screen.getAllByText(HOSTILE)).toHaveLength(3);
  expect(screen.getByText(`"${HOSTILE}"`)).toBeTruthy();
  expect(images()).toBe(0);
});

test("markup in the story before the line is shown as text", async () => {
  await startReading({ answers: { deal: dealing(line(1, { before: [line(0, speaker)] })) } });

  expect(screen.getByText(HOSTILE)).toBeTruthy();
  expect(screen.getByText(`"${HOSTILE}"`)).toBeTruthy();
  expect(images()).toBe(0);
});

test("markup in who spoke a line adds nothing to the line's styling", async () => {
  await startReading({ answers: { deal: dealing(line(1, { who: HOSTILE })) } });

  const words = screen.getByText('"Line number 1"');

  expect(words.parentElement?.className).toBe("s s--big w-narrator");
});

test("markup in the lines up for review is shown as text", async () => {
  await startReading({ answers: { deal: dealing(line(1, speaker)) } });

  await markAll("Good");

  expect(screen.getByText(`${HOSTILE}: "${HOSTILE}"`)).toBeTruthy();
  expect(images()).toBe(0);
});

test("markup in why no lines were dealt is shown as text", async () => {
  openPicks({ answers: { deal: answer(409, { message: HOSTILE }) } });

  await pressWhenOpen();

  expect(await screen.findByText(HOSTILE)).toBeTruthy();
  expect(images()).toBe(0);
});

test.for<[string, Answers]>([
  ["the picks were refused", { prepare: answer(400, { message: HOSTILE }) }],
  ["the signed picks were refused", { submit: answer(400, { message: HOSTILE }) }],
  ["the lines timed out", { prepare: answer(409, { error: "sheet", message: HOSTILE }) }],
])("markup in why %s is shown as text", async ([, answers]) => {
  await startReading({ answers });
  await markAll("Good", "Good");

  await press("Sign and send");

  expect(await screen.findByText(HOSTILE)).toBeTruthy();
  expect(images()).toBe(0);
});

test("markup in a wallet's name is shown as text in the list to pick from", async () => {
  openPicks({ wallets: [fakeWallet(), fakeWallet({ name: HOSTILE })] });

  await pressWhenOpen();

  expect(screen.getByRole("button", { name: HOSTILE }).childElementCount).toBe(0);
});
