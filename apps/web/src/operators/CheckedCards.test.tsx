import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { fakeDialogs } from "../testing/fakeDialog.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";
import { LIST_PATH, listOf } from "./testOperators.ts";

const CARDS_PATH = "/feed/operators/cards";
const MODEL = "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5aD2sXyHcE1pT";
const HOSTILE = '<img src=x onerror="alert(1)">';

const question = () => screen.getByText("Which cards have passed the check?");
const answered = () => within(question().closest("details") ?? document.body);

function card(changes: object = {}) {
  const cards = [{ name: "RTX 3060", driver: "NVIDIA 580.2" }];
  return { system: "linux", cards, model: MODEL, passed: 1, failed: 0, refused: false, ...changes };
}

async function opened(cards: FakeAnswer): Promise<string[]> {
  fakeDialogs();
  const models = answer(200, { models: [{ address: MODEL, name: "Qwen3-4B" }] });
  const asked = serverRoutes({
    [LIST_PATH]: listOf(),
    [CARDS_PATH]: cards,
    "/feed/models": models,
  });
  renderPage(<OperatorsPage />);
  await act(async () => {
    const details = question().closest("details");
    if (details) details.open = true;
    fireEvent(details ?? document.body, new Event("toggle"));
  });
  return asked;
}

const rows = async () => {
  const [, ...shown] = await answered().findAllByRole("row");
  return shown.map((row) =>
    within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  );
};

test("each card is shown with its driver, the model and how it did", async () => {
  const m5 = {
    system: "macos",
    cards: [{ name: "Apple M5", driver: "macOS 26.5.2" }],
    passed: 1200,
    failed: 1,
  };
  await opened(
    answer(200, {
      cards: [card(m5), card(), card({ system: "windows", passed: 0, failed: 2, refused: true })],
    }),
  );

  expect(await rows()).toEqual([
    ["Apple M5", "macOS 26.5.2", "Qwen3-4B", "Passed on 1,200 machines, failed on 1"],
    ["RTX 3060", "Linux, NVIDIA 580.2", "Qwen3-4B", "Passed on 1 machine"],
    ["RTX 3060", "Windows, NVIDIA 580.2", "Qwen3-4B", "Not used: failed on 2 machines"],
  ]);
});

test("the list is asked for only when the question is opened", async () => {
  fakeDialogs();
  const asked = serverRoutes({ [LIST_PATH]: listOf(), [CARDS_PATH]: answer(200, { cards: [] }) });

  renderPage(<OperatorsPage />);
  await act(async () => {});

  expect(asked.filter((url) => url.includes(CARDS_PATH))).toEqual([]);
});

test.for([
  ["no reports yet", answer(200, { cards: [] }), "No machine has reported its card yet."],
  [
    "a site that takes no cards",
    answer(404, {}),
    "Machines can't write answers here yet, so no card is listed.",
  ],
  [
    "a list that doesn't load",
    answer(503, {}),
    "The list didn't load. Close this question and open it again to retry.",
  ],
] as const)("%s is told so, with no table", async ([, cards, said]) => {
  await opened(cards);

  expect(await answered().findByText(said)).toBeTruthy();
  expect(answered().queryByRole("table")).toBeNull();
});

test("a card's name is shown as text, whatever a machine says", async () => {
  await opened(answer(200, { cards: [card({ cards: [{ name: HOSTILE, driver: "1" }] })] }));

  expect((await rows())[0]?.[0]).toBe(HOSTILE);
  expect(document.querySelector("img[src=x]")).toBeNull();
});
