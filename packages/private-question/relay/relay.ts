import { LARGEST_GROUP, SMALLEST_GROUP } from "../group.ts";
import { leafOf, pairOf } from "../receipt/receipt.ts";
import { isSignedBy } from "../receipt/signature.ts";
import type { Ending, Question } from "./case.ts";
import { Case } from "./case.ts";
import type { Start } from "./desk.ts";
import { Desk } from "./desk.ts";
import { agree, wrongMarks } from "./marks.ts";
import type { NoAnswer, Order, SignedBy, TwoSigned } from "./orders.ts";

const MOST_FRESH_PAIRS = 3;

export type SignedAnswer = { readonly question: string; readonly attempt: number; readonly signed: SignedBy };

function isAGroup(group: readonly string[]): boolean {
  const different = new Set(group).size;
  return different === group.length && different >= SMALLEST_GROUP && different <= LARGEST_GROUP;
}

const noAnswer = (question: string, why: NoAnswer): Order => ({ do: "tell-no-answer", question, why });

export class PrivateRelay {
  readonly #desk = new Desk();
  readonly #cases = new Map<string, Case>();
  readonly #writing = new Map<string, string>();
  readonly #mostBytes: number;
  #bytes = 0;
  #arrivals = 0;

  constructor(mostBytes: number) {
    this.#mostBytes = mostBytes;
  }

  hasRoomFor(bytes: number): boolean {
    return this.#bytes + bytes <= this.#mostBytes;
  }

  ask(question: Question): Order[] {
    return this.#cases.has(question.id) ? [] : this.#open(question, this.#arrivals++);
  }

  lockedAgain(before: string, question: Question): Order[] | null {
    const asked = this.#cases.get(before);
    return asked?.isInLine ? [...this.#close(asked), ...this.#open(question, asked.arrival)] : null;
  }
  ready(machine: string): Order[] {
    return [...this.#dropWritingOf(machine), ...this.#begin(this.#desk.ready(machine))];
  }

  gone(machine: string): Order[] {
    this.#desk.gone(machine);
    return this.#dropWritingOf(machine);
  }

  written(question: string, machine: string, now: number): Order[] {
    return this.#ended(question, machine, "written", now);
  }

  refused(question: string, machine: string, now: number): Order[] {
    return this.#ended(question, machine, "refused", now);
  }

  async signed({ question, attempt, signed }: SignedAnswer): Promise<Order[]> {
    const isGenuine = isSignedBy(signed.machine, await leafOf(signed.statement), signed.signature);
    const asked = this.#cases.get(question);
    const run = asked?.runs.get(signed.machine);
    if (!asked || !run || !asked.isWritten || asked.attempt !== attempt) return [];
    if (!isGenuine) return this.late(question, signed.machine);
    run.signed = signed;
    const both = asked.signatures;
    if (both === null) return [];
    return agree(both) ? this.#deliver(asked, both) : this.#checkAgain(asked, both);
  }

  late(question: string, machine: string): Order[] {
    const asked = this.#cases.get(question);
    if (!asked?.runs.has(machine)) return [];
    const stops = this.#stop(asked, [machine]);
    asked.leaveOut(machine);
    return [...stops, { do: "mark-late", question, machine }, ...this.#findMachines(asked)];
  }

  cancel(question: string): Order[] {
    const asked = this.#cases.get(question);
    return asked ? this.#close(asked) : [];
  }

  aheadOf(question: string): number | null {
    const waiting = this.#cases.get(question)?.waiting;
    return waiting ? this.#desk.aheadOf(waiting) : null;
  }

  #open(question: Question, arrival: number): Order[] {
    if (!isAGroup(question.group)) return [noAnswer(question.id, "bad-group")];
    if (!this.hasRoomFor(question.bytes)) return [noAnswer(question.id, "line-full")];
    const asked = new Case(question, arrival);
    this.#cases.set(question.id, asked);
    this.#bytes += question.bytes;
    return this.#findMachines(asked);
  }

  #ended(question: string, machine: string, how: Ending, now: number): Order[] {
    const asked = this.#cases.get(question);
    const run = asked?.runs.get(machine);
    if (!asked || !run || run.ended !== null) return [];
    asked.end(run, how);
    this.#writing.delete(machine);
    return asked.hasEnded ? this.#compare(asked, now) : [];
  }

  #compare(asked: Case, now: number): Order[] {
    const { id } = asked.question;
    const { refusing } = asked;
    if (asked.isUnreadable) return [...this.#close(asked), noAnswer(id, "unreadable")];
    if (refusing !== null) return this.#passOver(asked, refusing);
    asked.askedToSignAt = now;
    const [one = "", other = ""] = asked.runs.keys();
    return [{ do: "sign", question: id, attempt: asked.attempt, machines: pairOf(one, other), at: now }];
  }

  #passOver(asked: Case, machine: string): Order[] {
    asked.leaveOut(machine);
    return [{ do: "pass-over", question: asked.question.id, machine }, ...this.#findMachines(asked)];
  }

  #dropWritingOf(machine: string): Order[] {
    const question = this.#writing.get(machine);
    return question === undefined ? [] : this.late(question, machine);
  }

  #findMachines(asked: Case): Order[] {
    if (asked.waiting !== null) this.#desk.withdraw(asked.waiting);
    asked.waiting = asked.whatIsMissing();
    if (asked.waiting === null) return [...this.#close(asked), noAnswer(asked.question.id, "no-machines-left")];
    return this.#begin(this.#desk.startOrWait(asked.waiting));
  }

  #begin(start: Start | null): Order[] {
    if (start === null) return [];
    this.#cases.get(start.question)?.begin(start.machines);
    for (const machine of start.machines) this.#writing.set(machine, start.question);
    return [{ do: "answer", ...start }];
  }

  #deliver(asked: Case, agreed: TwoSigned): Order[] {
    const marks = wrongMarks(asked.disagreements, agreed).map((mark): Order => ({ do: "mark-wrong", mark }));
    return [...this.#close(asked), { do: "deliver", question: asked.question.id, agreed, at: asked.askedToSignAt }, ...marks];
  }

  #checkAgain(asked: Case, both: TwoSigned): Order[] {
    const { id } = asked.question;
    const machines = both.map(({ machine }) => machine);
    asked.disagreements.push(both);
    for (const machine of machines) {
      asked.leaveOut(machine);
      this.#desk.gone(machine);
    }
    const retest: Order = { do: "retest", machines };
    if (asked.disagreements.length > MOST_FRESH_PAIRS) return [...this.#close(asked), retest, noAnswer(id, "machines-disagree")];
    return [retest, { do: "check-again", question: id }, ...this.#findMachines(asked)];
  }

  #stop({ question: { id } }: Case, among: Iterable<string>): Order[] {
    const machines = [...among].filter((machine) => this.#writing.get(machine) === id);
    for (const machine of machines) this.#writing.delete(machine);
    return machines.length === 0 ? [] : [{ do: "stop", question: id, machines }];
  }

  #close(asked: Case): Order[] {
    if (asked.waiting !== null) this.#desk.withdraw(asked.waiting);
    this.#cases.delete(asked.question.id);
    this.#bytes -= asked.question.bytes;
    return this.#stop(asked, asked.runs.keys());
  }
}
