import type { Failure, Trial } from "../../../packages/private-question/known/index.ts";
import { fromBase64 } from "../../../packages/private-question/relay/index.ts";
import type { SignedBy } from "../../../packages/private-question/relay/index.ts";
import type { Due } from "./due.ts";
import type { Ending, Hearing, Writing } from "./hearing.ts";
import type { Machines, Resting } from "./machines.ts";
import { newName } from "./new-name.ts";
import type { Debt } from "./owed.ts";
import type { Post } from "./post.ts";

const SECOND_MS = 1000;
const LONGEST_TEST_PIECES = 10_000;

export type StartTrial = (machine: string) => Promise<Pick<Trial, "locked" | "started" | "read" | "signRequest" | "judge">>;
type Test = { readonly question: string; readonly trial: Awaited<ReturnType<StartTrial>>; pieces: number; request: ReturnType<Trial["signRequest"]> | null };
type Ways = {
  readonly start: StartTrial;
  readonly due: Due;
  readonly post: Post;
  readonly machines: Machines;
  readonly free: (machine: string) => void;
  readonly putOut: (machine: string, why: Resting) => void;
  readonly onFailed: (proof: Failure) => void;
};

export class Tester implements Hearing {
  readonly #ways: Ways;
  readonly #tests = new Map<string, Test>();
  #making: Promise<unknown> = Promise.resolve();

  constructor(ways: Ways) {
    this.#ways = ways;
  }

  isAbout({ machine, question }: Debt): boolean {
    return this.#tests.get(machine)?.question === question;
  }

  begin(machine: string): void {
    this.#making = this.#making.then(() => this.#give(machine)).catch(() => this.#ways.putOut(machine, "resting"));
  }

  drop(machine: string): void {
    const test = this.#tests.get(machine);
    if (test === undefined) return;
    this.#ways.post.forget({ machine, question: test.question });
    this.#tests.delete(machine);
  }

  async wrote(debt: Debt, writing: Writing): Promise<void> {
    const test = this.#tests.get(debt.machine);
    if (test === undefined) return;
    if (writing.tell === "started") return test.trial.started(fromBase64(writing.nonce));
    test.pieces += 1;
    if (test.pieces > LONGEST_TEST_PIECES) return this.late(debt);
    await test.trial.read(fromBase64(writing.piece));
  }

  ended({ machine, question }: Debt, how: Ending): void {
    const test = this.#tests.get(machine);
    if (test === undefined || how === "refused") return this.#fail(machine);
    test.request = test.trial.signRequest(Math.floor(Date.now() / SECOND_MS));
    const { machines, at } = test.request;
    this.#ways.post.send([machine], { do: "sign", question, attempt: 0, machines: [...machines], at }, { tell: "signature", attempt: 0 });
  }

  async signed({ machine }: Debt, _attempt: number, signed: SignedBy): Promise<void> {
    const test = this.#tests.get(machine);
    if (!test?.request) return;
    const verdict = await test.trial.judge(signed, test.request);
    if (this.#tests.get(machine) !== test) return;
    if (!verdict.passed) return this.#fail(machine, verdict.proof);
    this.drop(machine);
    this.#ways.due.passed(machine, Date.now());
    this.#ways.free(machine);
  }

  late({ machine }: Debt): void {
    this.#ways.putOut(machine, "resting");
  }

  async #give(machine: string): Promise<void> {
    const { start, machines, post } = this.#ways;
    const session = machines.of(machine);
    if (session === undefined || this.#tests.has(machine)) return;
    const trial = await start(machine);
    if (machines.of(machine) !== session) return;
    const question = newName();
    this.#tests.set(machine, { question, trial, pieces: 0, request: null });
    post.send([machine], { do: "answer", question, locked: JSON.stringify(trial.locked) }, { tell: "start" });
  }

  #fail(machine: string, proof: Failure | null = null): void {
    const { due, putOut, onFailed } = this.#ways;
    if (proof !== null) onFailed(proof);
    due.doubted(machine);
    putOut(machine, "needs-a-test");
  }
}
