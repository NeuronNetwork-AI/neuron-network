import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { fakeDialogs } from "../testing/fakeDialog.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";
import {
  cellsOfRows,
  checker,
  factsShown,
  LIST_PATH,
  listOf,
  panel,
  writer,
} from "./testOperators.ts";

const HOSTILE = '<img src=x onerror="alert(1)">';
const LARGE = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";
const SMALL = "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5aD2sXyHcE1pT";
const RECORDED = { mode: "all", from: 10, seen: 40, run: 40, taken: 7, recorded: [LARGE] };

async function showing(list: object, models?: FakeAnswer): Promise<string[]> {
  fakeDialogs();
  const routes = { [LIST_PATH]: listOf(list), ...(models && { "/feed/models": models }) };
  const asked = serverRoutes(routes);
  renderPage(<OperatorsPage />);
  await panel().findAllByTitle(/: see its numbers$/);
  return asked;
}

function open(): void {
  fireEvent.click(panel().getByTitle(/: see its numbers$/));
}

test("a card that writes answers is listed with its job, its work and that it takes work", async () => {
  await showing({ writers: [writer({ cards: 8, cardBytes: 96 * 2 ** 30 })] });

  const work = "1,200 answers8 GPUs (96 GB)";
  expect(cellsOfRows()).toEqual([["Abcd…WXyz", "Writes answers", work, "Taking work"]]);
});

test("opening a card shows what it wrote, was late with and got wrong", async () => {
  await showing({ writers: [writer({ cards: 1, cardBytes: 16 * 2 ** 30, shared: true })] });

  open();

  expect(screen.getByRole("dialog").textContent).toContain("AbcdEFGHijklMNOPqrstUVWXyz");
  expect(factsShown()).toEqual([
    ["GPUs", "1 (16 GB shared), as the machine says"],
    ["Answers written", "1,200"],
    ["Late", "3"],
    ["Wrong", "2"],
    ["Version", "Not known"],
    ["Status", "Taking work"],
  ]);
});

test("a click anywhere on a row opens its numbers, and Close shuts them", async () => {
  await showing({ writers: [writer()] });

  fireEvent.click(panel().getByText("Writes answers"));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));

  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a checking node's numbers give its whole history, with its days and no time", async () => {
  const odd = { at: [812, 4000], after: 3 };
  await showing({ list: [checker({ odd })] });

  open();

  expect(factsShown()).toEqual([
    ["Reporting since", "Dec 1, 2026"],
    ["Last report", "Dec 19, 2026"],
    ["Blocks run again", "1,200"],
    ["Version", "Not known"],
    ["Its result", "Same as ours at block 5,000"],
    ["Odd one out", "At blocks 812, 4,000. A node is taken off the list at 3 blocks."],
    ["Solana", "Matches at block 4,000"],
  ]);
});

test("the odd one out names the block and how many others got ours", async () => {
  await showing({
    list: [checker({ disagrees: 812, verdict: { slot: 812, kind: "odd", agree: 2 } })],
  });

  expect(cellsOfRows()[0]?.[3]).toBe("Odd one outat block 8122 other nodes got ours");
});

test("a machine reconnecting after an update is said to be, in the list and in its numbers", async () => {
  await showing({ writers: [writer({ reconnecting: true })] });

  open();

  expect(cellsOfRows()[0]?.[3]).toBe("Reconnecting");
  expect(factsShown().at(-1)).toEqual(["Status", "Reconnecting after an update"]);
});

test("a pending machine shows the day it was linked and no work", async () => {
  const pending = [{ key: "PendingPendingPending", job: "writes", since: "2026-12-19T12:00:00Z" }];
  await showing({ pending });

  open();

  expect(cellsOfRows()).toEqual([["Pend…ding", "Writes answers", "", "Pending"]]);
  expect(factsShown()).toEqual([
    ["Status", "Pending"],
    ["Since", "Dec 19, 2026"],
  ]);
});

test("a node with no room for a model names it in the list and in its numbers", async () => {
  const models = answer(200, {
    models: [
      { address: SMALL, name: "SmolLM2" },
      { address: LARGE, name: "Qwen3 4B" },
    ],
  });
  await showing({ list: [checker({ answers: RECORDED })] }, models);

  open();

  const work = "1,200 blockschecked every answertakes Qwen3 4B answers as recorded";
  const said = "checks SmolLM2 answers, takes Qwen3 4B answers as recorded (7 answers so far)";
  expect(cellsOfRows()[0]?.[2]).toBe(work);
  expect(factsShown()).toContainEqual(["Models", said]);
});

test("while the models' names can't be had, a node's model shows by its address", async () => {
  await showing({ list: [checker({ answers: RECORDED })] }, answer(503, {}));

  const work = "1,200 blockschecked every answertakes 4uQe…iofM answers as recorded";
  expect(cellsOfRows()[0]?.[2]).toBe(work);
});

test("markup in an operator's address is shown as text", async () => {
  await showing({ writers: [writer({ key: HOSTILE })] });

  open();

  expect(panel().getByTitle(`${HOSTILE}: see its numbers`).textContent).toBe('<img…1)">');
  expect(screen.getByText(HOSTILE)).toBeTruthy();
});

test("a node that has matched no checkpoint on Solana is not compared", async () => {
  await showing({ list: [checker({ solana: null })] });

  open();

  expect(factsShown()).toContainEqual(["Solana", "Not compared"]);
});

test("a node nobody else has weighed in on names no block in the list", async () => {
  await showing({
    list: [checker({ disagrees: 812, verdict: { slot: 812, kind: "alone" } })],
  });

  expect(cellsOfRows()[0]?.[3]).toBe("Says it differs");
});

test("a machine that can't check says why in the list and in its numbers", async () => {
  await showing({ list: [checker({ fault: { reason: "no-card", model: "M" } })] });

  open();

  expect(cellsOfRows()[0]?.[3]).toBe("Can't check hereno card could start the model");
  expect(factsShown()).toContainEqual([
    "Its result",
    "Can't check here (no card could start the model)",
  ]);
});

test("a list from a server that doesn't say faults shows none", async () => {
  await showing({ list: [checker({ fault: undefined })] });

  expect(cellsOfRows()[0]?.[3]).toBe("Same as ours");
});

test("a machine that says memory and no cards shows neither", async () => {
  await showing({ writers: [writer({ cards: 0, cardBytes: 16 * 2 ** 30 })] });

  open();

  expect(cellsOfRows()[0]?.[2]).toBe("1,200 answers");
  expect(factsShown()[0]).toEqual(["Answers written", "1,200"]);
});

test("the models' names aren't asked for while no node needs one", async () => {
  const asked = await showing({ list: [checker()] });

  expect(asked.filter((url) => url.endsWith(LIST_PATH))).toHaveLength(1);
  expect(asked.filter((url) => url.endsWith("/feed/models"))).toHaveLength(1);
});
