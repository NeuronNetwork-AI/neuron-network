import { fireEvent, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { all, box, click, find, openTerminal } from "./testing/openTerminal.tsx";

const END = { type: "end", turn: 1, reply: "Hi.", tokens: 2, steps: 1, ms: 900 };

function standAt(element: HTMLElement | null, top: number, bottom: number): void {
  if (!element) throw new Error("there is nothing to place");
  const spot = new DOMRect(400, top, 200, bottom - top);
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(spot);
}

test("the dust gathers while the model thinks, streams while it writes, then settles", async () => {
  const terminal = await openTerminal();
  const phase = () => find(".thinking-dust")?.className;
  expect(phase()).toBe("thinking-dust is-resting");

  await terminal.begin("first");
  expect(phase()).toBe("thinking-dust is-thinking");

  await terminal.hear({ type: "text", turn: 1, text: "Hi" });
  expect(phase()).toBe("thinking-dust is-writing");

  await terminal.hear(END);
  expect(phase()).toBe("thinking-dust is-resting");
});

test("a press on the empty part of the chat box puts the cursor in it", async () => {
  await openTerminal();
  box().blur();

  const tools = find(".composer__tools");
  if (!tools) throw new Error("the chat box has no tools");
  fireEvent.mouseDown(tools);

  expect(document.activeElement).toBe(box());
});

test("the Commands button lists the commands and starts one", async () => {
  await openTerminal();
  const commands = screen.getByRole("button", { name: "Commands" });

  await click(".composer__slash");

  expect(box().value).toBe("/");
  expect(commands.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getAllByRole("option").length).toBeGreaterThan(1);
});

test("the models menu opens below the whole chat box, not over its edge", async () => {
  await openTerminal();
  standAt(find("[data-box]"), 200, 320);
  standAt(find(".composer__pick"), 270, 306);

  await click(".composer__pick");

  expect(all('[role="menu"]').map(({ style }) => [style.left, style.top])).toEqual([
    ["400px", "328px"],
  ]);
});

test("the models menu is as wide as the chat box and follows it while it grows", async () => {
  const resized: (() => void)[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(hear: () => void) {
        resized.push(hear);
      }
      observe() {}
      disconnect() {}
    },
  );
  await openTerminal();
  standAt(find("[data-box]"), 200, 250);
  await click(".composer__pick");

  standAt(find("[data-box]"), 180, 300);
  resized.forEach((hear) => hear());

  expect(all('[role="menu"]').map(({ style }) => [style.width, style.top])).toEqual([
    ["200px", "308px"],
  ]);
});

test.for([".composer__pick", ".composer__slash"])(
  "pressing %s leaves the cursor in the chat box, so the box stays open",
  async (button) => {
    await openTerminal();
    const pressed = find(button);
    if (!pressed) throw new Error(`there is no ${button}`);

    const movesFocus = fireEvent.mouseDown(pressed);

    expect(movesFocus).toBe(false);
  },
);

test("pointing at a model takes the highlight from the one that had it", async () => {
  await openTerminal();
  await click(".composer__pick");
  const [chosen, other] = screen.getAllByRole("menuitemradio");
  if (!chosen || !other) throw new Error("the menu lists fewer than two models");
  expect(document.activeElement).toBe(chosen);

  fireEvent.mouseEnter(other);

  expect(document.activeElement).toBe(other);
});
