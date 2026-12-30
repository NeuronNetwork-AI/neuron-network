import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { WhatRunsWherePage } from "./WhatRunsWherePage.tsx";

const EXPLORER = "https://explorer.solana.com/address";

test("On this page lists the two headings that can be linked to", () => {
  renderPage(<WhatRunsWherePage />);

  const list = screen.getByText("On this page").parentElement;
  const listed = [...(list?.querySelectorAll("li a") ?? [])].map((link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);

  expect(listed).toEqual([
    ["What runs where", "#where-h"],
    ["Official links and addresses", "#links-h"],
  ]);
});

test("every address shown leads to that account on Solana's explorer", () => {
  renderPage(<WhatRunsWherePage />);

  const links = within(screen.getByRole("main")).getAllByRole("link", { name: /^\w{43,44}$/ });

  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    `${EXPLORER}/BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt`,
    `${EXPLORER}/HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b`,
    `${EXPLORER}/FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx`,
    `${EXPLORER}/DSxchsKqUd297p7DN93BTeZapUX5Lkf8Ny4MjoW3nkVH?cluster=devnet`,
  ]);
});

test("Copy beside the token puts the whole contract address on the clipboard", async () => {
  const reader = userEvent.setup();
  renderPage(<WhatRunsWherePage />);

  await reader.click(within(screen.getByRole("main")).getByRole("button", { name: "Copy" }));

  expect(await navigator.clipboard.readText()).toBe("9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump");
});
