import { expect, test } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import { all, box, click, find, openTerminal, say } from "./testing/openTerminal.tsx";

test("a saved choice of the removed terminal view is cleared", async () => {
  await openTerminal({ local: { "neuron.cli.view": "term", "neuron.cli.rail": "1" } });

  expect(localStorage.getItem("neuron.cli.view")).toBeNull();
  expect(localStorage.getItem("neuron.cli.rail")).toBe("1");
});

test("a model named in the address is the one chosen", async () => {
  const terminal = await openTerminal({ search: "?model=qwen" });

  await say("hello");

  expect(terminal.posted()).toEqual([{ text: "hello", model: "qwen" }]);
});

test("a model in the address that isn't offered falls back to the first one", async () => {
  const terminal = await openTerminal({ search: "?model=gpt" });

  await say("hello");

  expect(terminal.posted()).toEqual([{ text: "hello", model: "smol" }]);
});

test("picking another model in the menu sends the next message to it", async () => {
  const terminal = await openTerminal();
  await click(".composer__pick");
  await click(".menu__model", 1);

  await say("hello");

  expect(terminal.posted()).toEqual([{ text: "hello", model: "qwen" }]);
});

test("a saved list of recent conversations that isn't a list is ignored", async () => {
  await openTerminal({ local: { "neuron.cli.recents": "{broken" } });

  expect(find(".side__recents")?.hidden).toBe(true);
});

test("a chain with no model running says so in the box", async () => {
  await openTerminal({ models: [] });

  expect(box().placeholder).toBe("No model is running right now");
});

test.for([
  {
    terminal: "a terminal that isn't open closes the box",
    status: answer(404, {}),
    label: "Closed",
  },
  {
    terminal: "a terminal that can't be reached closes the box",
    status: () => Promise.reject(new TypeError("down")),
    label: "Can't reach it",
  },
])("$terminal", async ({ status, label }) => {
  await openTerminal({ status });

  expect(box().disabled).toBe(true);
  expect(all(".top span").map((node) => node.textContent)).toContain(label);
});

test("while the chain restarts, the updating message sits over the conversation", async () => {
  await openTerminal({ posts: [answer(503, { error: "down" })] });

  await say("hello");

  expect(find("#main")?.textContent).toContain("Updating, back in a moment");
});
