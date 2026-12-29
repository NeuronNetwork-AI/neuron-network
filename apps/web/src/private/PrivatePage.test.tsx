import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import type { Step } from "../../../../packages/private-question/ask/index.ts";
import { renderPage } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { PrivatePage } from "./PrivatePage.tsx";
import type { Talk } from "./talk.ts";

const TRIAL = { model: "aa", machines: [{ machine: "m1", lockKey: "" }] };
const HOSTILE = '<img src=x onerror="alert(1)">';

type Answered = Extract<Step, { step: "answered" }>;
const answered = (text: string): Step => {
  const answer = { words: new TextEncoder().encode(text) };
  return { step: "answered", answer } as unknown as Answered;
};
const words = (text: string): Step => ({ step: "words", text });

class ScriptedTalk implements Talk {
  readonly asked: string[] = [];
  readonly ends: number[] = [];
  #next: ((step: Step | Error) => void) | null = null;

  async *ask(text: string, signal: AbortSignal): AsyncGenerator<Step> {
    this.asked.push(text);
    for (;;) {
      const step = await new Promise<Step | Error>((resolve) => {
        this.#next = resolve;
        signal.addEventListener("abort", () => resolve(new Error("aborted")), { once: true });
      });
      if (step instanceof Error) throw step;
      yield step;
      if (["answered", "not-proven", "no-answer"].includes(step.step)) return;
    }
  }

  end(): void {
    this.ends.push(this.asked.length);
  }

  async tell(step: Step | Error): Promise<void> {
    await act(async () => {
      this.#next?.(step);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const box = () => screen.getByLabelText("Your question");
const button = (name: string) => screen.getByRole("button", { name });
const shown = () =>
  within(screen.getByRole("list", { name: "Your conversation" }))
    .queryAllByRole("listitem")
    .map((item) => [...item.querySelectorAll(":scope > p")].map((line) => line.textContent));

function opened() {
  const talk = new ScriptedTalk();
  const open = vi.fn(async () => talk);
  serverRoutes({});
  renderPage(<PrivatePage trial={TRIAL} open={open} />);
  const ask = (text: string) =>
    act(async () => {
      fireEvent.change(box(), { target: { value: text } });
      fireEvent.keyDown(box(), { key: "Enter" });
    });
  return { talk, open, ask };
}

test("while private questions are closed the page says so and has nowhere to type one", () => {
  const asked = serverRoutes({});

  renderPage(<PrivatePage trial={null} />);

  expect(screen.getByText(/you can't ask one here yet/)).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(asked.filter((url) => url.includes("/feed/private"))).toEqual([]);
});

test("a trial warns that its machines aren't sealed, before anything is typed", () => {
  opened();

  expect(screen.getByText(/aren't sealed.*Don't type anything private/)).toBeTruthy();
});

test("an answer is shown as it comes and called checked only once both machines signed it", async () => {
  const { talk, ask } = opened();
  await ask("What is this rash?");
  expect(shown()).toEqual([["What is this rash?", "Locking your question on this device…"]]);

  await talk.tell({ step: "waiting", ahead: 2 });
  expect(shown()).toEqual([["What is this rash?", "2 questions are before yours…"]]);
  await talk.tell(words("It may "));
  await talk.tell(words("be heat."));
  expect(shown()).toEqual([
    ["What is this rash?", "It may be heat.", "Being written, not checked yet"],
  ]);
  expect(screen.queryByText("Save this answer")).toBeNull();
  await talk.tell(answered("It may be heat."));
  expect(screen.getByText("Save this answer")).toBeTruthy();

  const checked = "Checked: two machines on the list signed this same answer";
  expect(shown()).toEqual([["What is this rash?", "It may be heat.", checked]]);
  expect(talk.asked).toEqual(["What is this rash?"]);
});

test("words from machines that dropped out are cleared before others begin again", async () => {
  const { talk, ask } = opened();
  await ask("Hi");
  await talk.tell(words("Half an ans"));

  await talk.tell({ step: "starts-over" });

  expect(shown()).toEqual([["Hi", "Asking other machines…"]]);
});

test.for([
  [{ step: "not-proven", why: "bad-signature" }, /without proof.*isn't shown/],
  [{ step: "no-answer", why: "machines-disagree" }, /didn't agree/],
  [{ step: "no-answer", why: "line-full" }, /Too many questions are waiting/],
  [new Error("site.test can't be reached."), /can't be reached/],
] as const)("nothing of an answer stays when it ends with %o", async ([ending, said]) => {
  const { talk, ask } = opened();
  await ask("Hi");
  await talk.tell(words("Something wrong"));

  await talk.tell(ending as unknown as Step);

  const [[question, state, more] = []] = shown();
  expect(question).toBe("Hi");
  expect(state).toMatch(said);
  expect(more).toBeUndefined();
});

test("a question can be stopped, and the next one can be asked", async () => {
  const { talk, ask } = opened();
  await ask("Tell me a story");
  await talk.tell(words("Once"));

  await act(async () => void fireEvent.click(button("Stop")));

  const stopped = "Stopped. This question isn't part of the conversation.";
  expect(shown()).toEqual([["Tell me a story", stopped]]);
  await ask("Another");
  expect(talk.asked).toEqual(["Tell me a story", "Another"]);
});

test("a second question waits until the last one is over", async () => {
  const { talk, ask } = opened();
  await ask("One");

  await ask("Two");

  expect(talk.asked).toEqual(["One"]);
  expect(box()).toHaveProperty("value", "Two");
});

test("both questions go to the same conversation, and forgetting it ends that one", async () => {
  const { talk, open, ask } = opened();
  await ask("One");
  await talk.tell(answered("1"));
  await ask("Two");
  await talk.tell(answered("2"));
  expect(open).toHaveBeenCalledTimes(1);

  fireEvent.click(button("Forget it now"));

  expect(shown()).toEqual([]);
  expect(talk.ends).toEqual([2]);
});

test.for([
  ["a new line", { key: "Enter", shiftKey: true }],
  ["choosing a character", { key: "Enter", isComposing: true }],
] as const)("Enter doesn't send the question while it means %s", ([, press]) => {
  const { open } = opened();
  fireEvent.change(box(), { target: { value: "Half a question" } });

  fireEvent.keyDown(box(), press);

  expect(box()).toHaveProperty("value", "Half a question");
  expect(open).not.toHaveBeenCalled();
});

test("nothing is written to the device, and an answer is shown as text", async () => {
  const { talk, ask } = opened();
  await ask("A secret");
  await talk.tell(answered(HOSTILE));

  expect(shown()[0]?.[1]).toBe(HOSTILE);
  expect(document.querySelector("img[src=x]")).toBeNull();
  expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
});
