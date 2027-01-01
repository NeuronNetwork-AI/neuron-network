import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { fakeDialogs } from "../testing/fakeDialog.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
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

const LARGE = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";
const SMALL = "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5aD2sXyHcE1pT";
const KEY = "BothJobsBBBBBBBBBBBBBBBBBBBBzzzz";
const NAMES = answer(200, {
  models: [
    { address: SMALL, name: "SmolLM2" },
    { address: LARGE, name: "Qwen3 4B" },
  ],
});
const EVERY = { mode: "all", from: 10, seen: 40, run: 40, taken: 0, recorded: [] };

async function showing(list: object): Promise<void> {
  fakeDialogs();
  serverRoutes({ [LIST_PATH]: listOf(list), "/feed/models": NAMES });
  renderPage(<OperatorsPage />);
  await panel().findAllByTitle(/: see its numbers$/);
}

test("a machine that writes shows the models it writes with, in the list and in its numbers", async () => {
  await showing({ writers: [writer({ models: [LARGE, SMALL] })] });

  fireEvent.click(panel().getByTitle(/: see its numbers$/));

  expect(await panel().findByText("Qwen3 4B and SmolLM2")).toBeTruthy();
  expect(factsShown()[0]).toEqual(["Writes with", "Qwen3 4B and SmolLM2"]);
});

test("a checking node shows the models whose answers it runs again", async () => {
  const answers = { ...EVERY, recorded: [LARGE] };
  await showing({ list: [checker({ answers })] });

  expect(await panel().findByText("SmolLM2")).toBeTruthy();
  expect(cellsOfRows()[0]?.[1]).toBe("Checks the chainSmolLM2");
});

test.for([
  ["not linked", false, "Checks the chainSmolLM2Not linked to a wallet", "Not linked"],
  ["linked", true, "Checks the chainSmolLM2", "Linked"],
] as const)("a node that checks and is %s says so", async ([, linked, job, wallet]) => {
  const answers = { ...EVERY, recorded: [LARGE] };
  await showing({ list: [checker({ answers, linked })] });

  expect(cellsOfRows()[0]?.[1]).toBe(job);
  fireEvent.click(panel().getByTitle(/: see its numbers$/));
  expect(factsShown()).toContainEqual(["Wallet", wallet]);
});

test("a node whose link isn't known says nothing of a wallet", async () => {
  await showing({ list: [checker()] });

  fireEvent.click(panel().getByTitle(/: see its numbers$/));
  expect(factsShown().map(([name]) => name)).not.toContain("Wallet");
});

test("a node that takes every answer as recorded names no model it checks", async () => {
  await showing({ list: [checker({ answers: { ...EVERY, mode: "none" } })] });

  expect(cellsOfRows()[0]?.[1]).toBe("Checks the chain");
});

test("a machine that does both jobs with one key is one operator, with both jobs and both works", async () => {
  const both = { writers: [writer({ key: KEY, models: [SMALL] })], count: 1, reports: 4 };
  await showing({ ...both, list: [checker({ key: KEY, answers: EVERY })] });

  await panel().findByText(/^writes with SmolLM2; checks/);
  const [row, ...others] = cellsOfRows();
  expect(others).toEqual([]);
  expect(row?.[1]).toBe(
    "Writes answers and checks the chainwrites with SmolLM2; checks SmolLM2 and Qwen3 4B",
  );
  expect(row?.[2]).toBe("1,200 answers1,200 blockschecked every answer");
  expect(row?.[3]).toBe("Taking work");
  expect(panel().getByText("1 operator, 1,200 answers written, 4 reports")).toBeTruthy();
});

test("a machine that does both jobs shows what its check found when the chain differs there", async () => {
  const differs = checker({ key: KEY, agrees: false });
  await showing({ writers: [writer({ key: KEY })], list: [differs], count: 1 });

  expect(cellsOfRows()[0]?.[3]).toBe("Not the same as ours");
});

test("opening a machine that does both jobs shows the numbers of both, with its version once", async () => {
  await showing({ writers: [writer({ key: KEY })], list: [checker({ key: KEY })], count: 1 });

  fireEvent.click(panel().getByTitle(/: see its numbers$/));

  const names = factsShown().map(([name]) => name);
  expect(screen.getByRole("dialog").textContent).toContain("Writes answers and checks the chain");
  expect(names.filter((name) => name === "Version")).toHaveLength(1);
  expect(names).toEqual(expect.arrayContaining(["Answers written", "Blocks run again", "Solana"]));
});
