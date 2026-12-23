import { act, fireEvent, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { fakeDialogs } from "../testing/fakeDialog.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";
import { cellsOfRows, checker, LIST_PATH, listOf, panel, writer } from "./testOperators.ts";

const LOG_HAS_ALL = "The list holds 1 of the 1,500 that check the chain. The log has them all.";

function openWith(list: FakeAnswer): string[] {
  fakeDialogs();
  const asked = serverRoutes({ [LIST_PATH]: list });
  renderPage(<OperatorsPage />);
  return asked;
}

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

function inTurn(...answers: readonly FakeAnswer[]): FakeAnswer {
  let asked = 0;
  return () => (answers[Math.min(asked++, answers.length - 1)] ?? answer(503, {}))();
}

test("the list says it is loading until it arrives", () => {
  openWith(() => new Promise<Response>(() => undefined));

  expect(panel().getByText("Loading the list…")).toBeTruthy();
});

test("an empty list invites the reader to be the first, in place of the table", async () => {
  openWith(listOf());

  expect(await panel().findByRole("button", { name: "Join the network" })).toBeTruthy();
  expect(panel().queryByRole("table")).toBeNull();
});

test("a list cut short says how many there are in all", async () => {
  openWith(listOf({ list: [checker()], count: 1500 }));

  expect(await panel().findByText(LOG_HAS_ALL)).toBeTruthy();
});

test("the count over the list says one operator and one answer without an s", async () => {
  openWith(listOf({ writers: [writer({ written: 1 })] }));

  expect(await panel().findByText("1 operator · 1 answer written · 0 reports")).toBeTruthy();
});

test("pending operators are counted apart, and the list isn't called empty", async () => {
  const pending = [
    { key: "First", job: "writes", since: null },
    { key: "Second", job: "checks", since: null },
  ];
  openWith(listOf({ pending }));

  const counts = "0 operators · 2 pending · 0 answers written · 0 reports";
  expect(await panel().findByText(counts)).toBeTruthy();
  expect(panel().queryByRole("button", { name: "Join the network" })).toBeNull();
});

test("a server not collecting reports is said plainly", async () => {
  openWith(answer(404, {}));

  expect(await panel().findByText("Reports aren't being collected right now.")).toBeTruthy();
});

test.for([
  ["a list that isn't JSON", () => new Response("<html>")],
  ["a list with a row missing its key", listOf({ list: [checker({ key: undefined })] })],
  ["a server that can't be reached", () => Promise.reject(new TypeError("down"))],
] as const)("%s says on one's own machine how to start the server", async ([, given]) => {
  openWith(given);

  const command = "npm run terminal -- --model smollm2-360m-instruct --keep-chain --operators";
  expect(await panel().findByText(command)).toBeTruthy();
});

test("away from one's own machine a failed list can be tried again", async () => {
  vi.stubGlobal("location", { hostname: "neuronnetwork.dev", hash: "" });
  openWith(inTurn(answer(503, {}), listOf({ writers: [writer()] })));

  fireEvent.click(await panel().findByRole("button", { name: "Try again" }));

  expect(await panel().findByRole("table")).toBeTruthy();
});

test("a failed refresh keeps the list already on the page", async () => {
  vi.useFakeTimers();
  const asked = openWith(inTurn(listOf({ writers: [writer()] }), answer(503, {})));
  await wait(0);

  await wait(60_000);

  expect(asked.filter((url) => url.endsWith(LIST_PATH))).toHaveLength(2);
  expect(cellsOfRows()).toHaveLength(1);
});

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    writer({ key: `${String(index + 1).padStart(4, "0")}-machine-xxxx` }),
  );

test("twenty-five operators fit on one page with nothing to turn", async () => {
  openWith(listOf({ writers: numbered(25) }));
  await panel().findAllByTitle(/: see its numbers$/);

  expect(cellsOfRows()).toHaveLength(25);
  expect(panel().queryByRole("button", { name: "Next" })).toBeNull();
});

test("the twenty-sixth operator is on a second page, and the buttons stop at the end", async () => {
  openWith(listOf({ writers: numbered(26) }));

  fireEvent.click(await panel().findByRole("button", { name: "Next" }));

  expect(screen.getByText("Page 2 of 2")).toBeTruthy();
  expect(cellsOfRows().map(([operator]) => operator)).toEqual(["0026…xxxx"]);
  expect(panel().getByRole("button", { name: "Next" }).hasAttribute("disabled")).toBe(true);
  expect(panel().getByRole("button", { name: "Previous" }).hasAttribute("disabled")).toBe(false);
});

test("a page that a refresh empties stays turned back when the list grows again", async () => {
  vi.useFakeTimers();
  const lists = [26, 3, 26].map((count) => listOf({ writers: numbered(count) }));
  openWith(inTurn(...lists));
  await wait(0);
  fireEvent.click(panel().getByRole("button", { name: "Next" }));

  await wait(60_000);
  await wait(60_000);

  expect(screen.getByText("Page 1 of 2")).toBeTruthy();
});

test("a machine the page can't read is left out, and the others are still listed", async () => {
  const list = [{ key: 5 }, checker({ key: "GoodCheckerAAAAAAAAAAzzzz" })];
  const writers = [null, writer({ key: "GoodWriterAAAAAAAAAAAyyyy" })];
  openWith(listOf({ list, writers, count: 2 }));
  await panel().findByText(/2 operators|3 operators/);

  expect(cellsOfRows().map(([operator]) => operator)).toEqual(["Good…yyyy", "Good…zzzz"]);
});
