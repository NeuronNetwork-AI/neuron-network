// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { down, openExplorer } from "./testing/openExplorer.tsx";
import { SIGNATURE } from "./testing/transactions.ts";

const ADDRESS = "Vote111111111111111111111111111111111111111";

function search(typed: string): void {
  openExplorer("?network=devnet", down);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: typed } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

test.for([
  [" #1,234_567 ", "#/block/1234567"],
  [`https://solscan.io/tx/${SIGNATURE}?cluster=devnet`, `#/tx/${SIGNATURE}`],
  [`"${ADDRESS}"`, `#/address/${ADDRESS}`],
] as const)("searching %s opens %s", ([typed, hash]) => {
  search(typed);

  expect(location.hash).toBe(hash);
});

test("a search that is none of the three asks for one of them", async () => {
  search("hello");

  const words = "Enter a block number, a transaction signature or an address.";

  expect(await screen.findByText(words)).toBeDefined();
});

test("Other… opens the panel, and the address field shows only for another RPC", async () => {
  openExplorer("?network=devnet", down);
  const other = screen.getByText("Other…");

  fireEvent.click(other);

  expect(other.getAttribute("aria-expanded")).toBe("true");
  const address = screen.getByLabelText("RPC address", { selector: "input" });
  expect(address.closest("label")?.hidden).toBe(true);
  fireEvent.change(screen.getByLabelText("Network", { selector: "select" }), {
    target: { value: "custom" },
  });
  expect(address.closest("label")?.hidden).toBe(false);
});

test("connecting to another RPC reads it and remembers it", async () => {
  openExplorer("?network=devnet", down);
  fireEvent.click(screen.getByText("Other…"));
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));

  expect(
    await screen.findByRole("heading", { level: 1, name: "Neuron Network on this computer" }),
  ).toBeDefined();
  expect(localStorage.getItem("neuron-explorer-endpoint")).toBe("http://127.0.0.1:8999");
});
