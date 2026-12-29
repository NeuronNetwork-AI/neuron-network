import { screen, within } from "@testing-library/react";
import { answer } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";

export const LIST_PATH = "/feed/operators/list";

export function checker(changes: object = {}) {
  return {
    key: "NodeKeyAAAAAAAAAAAAAAAAAAAAzzzz",
    first: "2026-12-01T12:00:00Z",
    last: "2026-12-20T11:55:00Z",
    active: true,
    reports: 4,
    slot: 5000,
    checked: 1200,
    agrees: true,
    disagrees: null,
    fault: null,
    solana: 4000,
    answers: null,
    ...changes,
  };
}

export function writer(changes: object = {}) {
  return {
    key: "AbcdEFGHijklMNOPqrstUVWXyz",
    written: 1200,
    late: 3,
    wrong: 2,
    out: false,
    ...changes,
  };
}

export function listOf(changes: object = {}): FakeAnswer {
  const empty = { list: [], writers: [], pending: [], count: 0, reports: 0 };
  return answer(200, { at: "2026-12-20T12:00:00Z", ...empty, ...changes });
}

export const panel = () => within(screen.getByRole("region", { name: "Operators" }));

export function cellsOfRows(): string[][] {
  const [, ...rows] = panel().getAllByRole("row");
  return rows.map((row) =>
    within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent ?? ""),
  );
}

export function factsShown(): [string, string][] {
  const dialog = within(screen.getByRole("dialog"));
  const values = dialog.getAllByRole("definition");
  return dialog
    .getAllByRole("term")
    .map((term, index) => [term.textContent ?? "", values[index]?.textContent ?? ""]);
}
