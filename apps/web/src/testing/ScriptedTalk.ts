import { act } from "@testing-library/react";
import type { Slip, Step } from "../../../../packages/private-question/ask/index.ts";
import type { Talk } from "../private/talk.ts";

type Answered = Extract<Step, { step: "answered" }>;
export const answered = (text: string): Step => {
  const answer = { words: new TextEncoder().encode(text) };
  return { step: "answered", answer } as unknown as Answered;
};
export const words = (text: string): Step => ({ step: "words", text });

export class ScriptedTalk implements Talk {
  readonly asked: string[] = [];
  readonly cameBackTo: Slip[] = [];
  readonly forgotten: Slip[] = [];
  readonly ends: number[] = [];
  #next: ((step: Step | Error) => void) | null = null;

  ask(text: string, signal: AbortSignal): AsyncGenerator<Step> {
    this.asked.push(text);
    return this.#steps(signal);
  }

  comeBack(slip: Slip, signal: AbortSignal): AsyncGenerator<Step> {
    this.cameBackTo.push(slip);
    return this.#steps(signal);
  }

  async forget(slip: Slip): Promise<void> {
    this.forgotten.push(slip);
  }

  async *#steps(signal: AbortSignal): AsyncGenerator<Step> {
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
