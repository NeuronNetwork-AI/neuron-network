import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UserEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { fakeDialogs } from "../testing/fakeDialog.ts";
import { renderPage } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";

const dialog = () => within(screen.getByRole("dialog"));
const setup = () => screen.getByLabelText("The setup to paste").textContent ?? "";
const copyButton = () => dialog().getByRole("button", { name: /Cop/ });

async function pressJoin(reader: UserEvent) {
  const [join] = screen.getAllByRole("button", { name: "Join the network" });
  if (join) await reader.click(join);
}

async function opened(platform = "MacIntel") {
  const reader = userEvent.setup();
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("");
  fakeDialogs();
  serverRoutes({});
  renderPage(<OperatorsPage />);
  await pressJoin(reader);
  return reader;
}

test.for([
  ["Win32", "Windows PC"],
  ["MacIntel", "Mac"],
  ["Linux x86_64", "Linux machine"],
  ["", "Linux machine"],
] as const)(
  'on a browser that says "%s", the setup starts out for a %s',
  async ([platform, noun]) => {
    await opened(platform);

    const start = `Set up this ${noun} to write Neuron Network's answers on its graphics card. `;
    expect(setup().startsWith(start)).toBe(true);
  },
);

test("with no job chosen there is no setup, nothing to copy, and the reader is told", async () => {
  const reader = await opened();

  await reader.click(dialog().getByRole("checkbox", { name: /Write answers/ }));

  expect(dialog().getByText("Choose at least one of these.").hasAttribute("hidden")).toBe(false);
  expect(copyButton().hasAttribute("disabled")).toBe(true);
  expect(setup()).toBe("");
});

test("choosing a job again brings the setup and the copy button back", async () => {
  const reader = await opened();
  await reader.click(dialog().getByRole("checkbox", { name: /Write answers/ }));

  await reader.click(dialog().getByRole("checkbox", { name: /Check the chain/ }));

  const start = "Set up this Mac to keep a copy of Neuron Network's chain and check it. ";
  expect(setup().startsWith(start)).toBe(true);
  expect(copyButton().hasAttribute("disabled")).toBe(false);
});

test("closed and opened again, the choice of computer is kept", async () => {
  const reader = await opened("Win32");
  await reader.click(dialog().getByRole("radio", { name: "Linux" }));
  await reader.click(dialog().getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  await pressJoin(reader);

  expect(setup().startsWith("Set up this Linux machine ")).toBe(true);
});

test("a click beside the window closes it, and a click inside doesn't", async () => {
  const reader = await opened();
  await reader.click(screen.getByLabelText("The setup to paste"));
  const window = screen.getByRole("dialog");

  await reader.click(window);

  expect(window.hasAttribute("open")).toBe(false);
});

test("copying puts the setup shown on the clipboard and says so", async () => {
  const reader = await opened();

  await reader.click(copyButton());

  expect(await dialog().findByRole("button", { name: "Copied" })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe(setup());
});

test("a browser that refuses to copy tells the reader to select it", async () => {
  const reader = await opened();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));

  await reader.click(copyButton());

  expect(await dialog().findByRole("button", { name: "Select it and copy" })).toBeTruthy();
});
