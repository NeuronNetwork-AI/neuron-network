import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { DocsTable } from "./DocsTable.tsx";
import { tableRow } from "./tableRow.ts";

const texts = (role: string) => screen.queryAllByRole(role).map((cell) => cell.textContent);

test("a table shows its column names and each row's cells in order", () => {
  renderPage(
    <DocsTable
      head={tableRow("Key", "Default")}
      rows={[tableRow(<code>rpcUrl</code>, "required"), tableRow("agents", "none")]}
    />,
  );

  expect(texts("columnheader")).toEqual(["Key", "Default"]);
  expect(texts("cell")).toEqual(["rpcUrl", "required", "agents", "none"]);
});

test("a table without column names has rows only", () => {
  renderPage(<DocsTable rows={[tableRow("Weights", "260K")]} />);

  expect(texts("rowgroup")).toEqual(["Weights260K"]);
});
