import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { CodeBlock } from "./CodeBlock.tsx";

const CODE = "npm run chain:node\nsolana transfer <address> 0.1";

test("Copy puts the code on the clipboard as written", async () => {
  const reader = userEvent.setup();
  render(<CodeBlock code={CODE} />);

  await reader.click(screen.getByRole("button", { name: "Copy" }));

  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe(
    "npm run chain:node\nsolana transfer <address> 0.1",
  );
});

test("a refused clipboard says to select and copy, then offers Copy again", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("no")) } });
  render(<CodeBlock code={CODE} />);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy" })));
  const refused = screen.getByRole("button").textContent;
  await act(() => vi.advanceTimersByTimeAsync(1_500));

  expect([refused, screen.getByRole("button").textContent]).toEqual(["Select and copy", "Copy"]);
});
