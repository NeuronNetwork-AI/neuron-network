import { screen, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { outlineOf } from "./programOutline.ts";
import { describeProgram } from "./programs.ts";
import { ProgramSection } from "./ProgramSection.tsx";

const IDL = {
  address: "Prog111",
  instructions: [
    {
      name: "close_up",
      docs: ["Closes `old_vault` when", "`left < 1`."],
      args: [],
      accounts: [
        { name: "owner", writable: true, signer: true },
        { name: "old_vault", optional: true, pda: {}, docs: ["Holds `dust_left` < 1."] },
        { name: "system_program", address: "1111", pda: {} },
      ],
    },
  ],
  errors: [{ code: 6000, name: "TooMuch", msg: "Over the `limit` <here>" }],
};

beforeEach(() => {
  const program = describeProgram(IDL, {
    title: "neuron_example",
    devnet: false,
    behind: null,
    blurb: "Keeps things.",
  });
  renderPage(<ProgramSection outline={outlineOf(program)} />);
});

const instruction = () => screen.getByRole("heading", { name: "close_up" }).closest("details");
const rows = () =>
  within(instruction() ?? document.body)
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));

test("an instruction without arguments goes from its words straight to its accounts", () => {
  const words = [...(instruction()?.querySelectorAll("p") ?? [])].map((p) => p.textContent);

  expect(words).toEqual(["Closes old_vault when left < 1.", "Accounts"]);
});

test("backticks in a doc comment become code, and a < stays a <", () => {
  const code = [...(instruction()?.querySelectorAll("p code") ?? [])];

  expect(code.map((part) => part.textContent)).toEqual(["old_vault", "left < 1"]);
});

test("each account is listed with its flags and notes", () => {
  expect(rows()).toEqual([
    ["Account", "Flags", "Notes"],
    ["owner", "writable signer", ""],
    ["old_vault", "optional", "Holds dust_left < 1. PDA"],
    ["system_program", "fixed", ""],
  ]);
});

test("an error message is shown as written", () => {
  expect(screen.getByRole("cell", { name: "Over the `limit` <here>" })).toBeTruthy();
});

test("a program that isn't deployed says its address is a local one", () => {
  const address = screen.getByText("Prog111").parentElement;

  expect(address?.textContent).toBe("Program ID (local validator only, not deployed)Prog111");
});
