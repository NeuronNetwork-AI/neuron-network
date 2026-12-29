import { screen, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { ProgramsPage } from "./ProgramsPage.tsx";

beforeEach(() => {
  renderPage(<ProgramsPage />);
});

test.for([
  "neuron-allowance",
  "neuron-allowance-instructions",
  "neuron-allowance-add-payee",
  "neuron-allowance-accounts",
  "neuron-allowance-type-payeeentry",
  "neuron-allowance-types",
  "neuron-allowance-type-allowancerules",
  "neuron-allowance-events",
  "neuron-allowance-errors",
  "neuron-bridge-rollup-withdraw",
  "neuron-check",
  "neuron-receipts",
  "neuron-record",
  "neuron-settlement-errors",
])("the address #%s still leads somewhere", (id) => {
  expect(document.getElementById(id)).not.toBeNull();
});

test("On this page lists each program and its parts, not each instruction", () => {
  const list = screen.getByText("On this page").parentElement ?? document.body;
  const links = within(list)
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));

  expect(links.slice(0, 7)).toEqual([
    "#neuron-allowance",
    "#neuron-allowance-instructions",
    "#neuron-allowance-accounts",
    "#neuron-allowance-types",
    "#neuron-allowance-events",
    "#neuron-allowance-errors",
    "#neuron-bridge",
  ]);
});

test("the top of the page says where each program is", () => {
  const lead = screen.getByText(/^Every instruction, account, event and error/);

  expect(lead.textContent).toBe(
    "Every instruction, account, event and error in the six Solana programs, generated from " +
      "their Anchor IDLs. neuron_allowance, neuron_check, neuron_record and neuron_settlement " +
      "are on Solana's test network (devnet) at the address shown. neuron_bridge and " +
      "neuron_receipts aren't deployed anywhere, and the address shown is the one they have on " +
      "a local validator. None of these is on mainnet. The language model's program, which " +
      "isn't an Anchor program, has been on mainnet since 2026-12-15 (The language model).",
  );
});

test("the programs' own files fill the reference", () => {
  const field = screen.getByRole("row", { name: "request_id Option<u64>" });

  expect(field).toBeTruthy();
});
