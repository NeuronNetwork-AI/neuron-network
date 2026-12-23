import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { renderPage } from "../testing/renderPage.tsx";
import { SiteFooter } from "./SiteFooter.tsx";

const CONTRACT_ADDRESS = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";

test("Copy puts the whole contract address on the clipboard and says so", async () => {
  const reader = userEvent.setup();
  renderPage(<SiteFooter />);

  await reader.click(screen.getByRole("button", { name: "Copy" }));

  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe(CONTRACT_ADDRESS);
});

test("a browser that refuses the clipboard tells the reader to select the address", async () => {
  const reader = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
  renderPage(<SiteFooter />);

  await reader.click(screen.getByRole("button", { name: "Copy" }));

  expect(await screen.findByRole("button", { name: "Select and copy" })).toBeTruthy();
});
