import { fromBase64, PrivateRelay } from "../../../packages/private-question/relay/index.ts";
import type { Join, LockedQuestion, WrongMark } from "../../../packages/private-question/relay/index.ts";
import type { Failure } from "../../../packages/private-question/known/index.ts";
import { AnswerBox } from "./answer-box.ts";
import type { Reading } from "./answer-box.ts";
import { Asked } from "./asked.ts";
import { Boxes } from "./boxes.ts";
import { Courier } from "./courier.ts";
import { Due } from "./due.ts";
import type { Hearing } from "./hearing.ts";
import { Machines } from "./machines.ts";
import { newName } from "./new-name.ts";
import { Owed } from "./owed.ts";
import type { Debt } from "./owed.ts";
import { Post } from "./post.ts";
import { PrivateRefusal } from "./refusals.ts";
import type { FromMachine, ToMachine } from "./schemas.ts";
import { Tester } from "./tester.ts";
import type { StartTrial } from "./tester.ts";

const LONGEST_HOLD_MS = 20_000;
const BETWEEN_PIECES_MS = 10_000;

export type PrivateRoomParts = {
  readonly listed: readonly string[];
  readonly site: string;
  readonly mostBytes: number;
  readonly startTrial: StartTrial;
  readonly onWrong: (mark: WrongMark) => void;
  readonly onFailed: (proof: Failure) => void;
};
export type Turn = { readonly pass: string; readonly turn: number; readonly tells: readonly FromMachine[] };
type Signing = Extract<FromMachine, { tell: "signed" }>;

const signedBy = (machine: string, { statement: { question, answer, rest }, signature }: Signing) => ({
  machine,
  statement: { question: fromBase64(question), answer: fromBase64(answer), rest: fromBase64(rest) },
  signature: fromBase64(signature),
});

export class PrivateRoom {
  readonly #relay: PrivateRelay;
  readonly #boxes: Boxes;
  readonly #owed = new Owed();
  readonly #due = new Due();
  readonly #machines: Machines;
  readonly #courier: Courier;
  readonly #asked: Asked;
  readonly #tester: Tester;

  constructor({ listed, site, mostBytes, startTrial, onWrong, onFailed }: PrivateRoomParts) {
    const [relay, boxes, owed, due] = [new PrivateRelay(mostBytes), new Boxes(mostBytes), this.#owed, this.#due];
    const machines = new Machines({ listed, site });
    const post = new Post(machines, owed);
    this.#tester = new Tester({ start: startTrial, due, post, machines, onFailed, free: (machine) => this.#courier.free(machine), putOut: (machine, why) => this.#courier.putOut(machine, why) });
    this.#courier = new Courier({ relay, boxes, machines, post, due, tester: this.#tester, onWrong });
    this.#asked = new Asked({ relay, boxes, owed, due, courier: this.#courier });
    [this.#relay, this.#boxes, this.#machines] = [relay, boxes, machines];
  }

  get machines(): number {
    return this.#machines.count;
  }

  holds(key: string, fingerprint: string): boolean {
    return this.#boxes.withKey(key)?.fingerprint === fingerprint;
  }

  ask(key: string, locked: LockedQuestion): void {
    const { fingerprint } = locked;
    if (this.#boxes.withKey(key) !== undefined) throw new PrivateRefusal("asked");
    const text = JSON.stringify(locked);
    this.#boxes.makeRoom();
    const isFull = this.#boxes.isFull || !this.#relay.hasRoomFor(text.length);
    if (isFull) throw new PrivateRefusal("full");
    const group = locked.openings.map(({ machine }) => machine);
    if (!this.#machines.areListed(group)) throw new PrivateRefusal("group");
    const question = newName();
    this.#boxes.open(new AnswerBox({ key, question, fingerprint, locked: text, now: Date.now() }));
    this.#courier.follow(this.#relay.ask({ id: question, group, bytes: text.length }));
  }

  async read(key: string, from: number): Promise<Reading & { ahead: number | null }> {
    const box = this.#boxOf(key);
    box.readAt = Date.now();
    const reading = await box.read(from, LONGEST_HOLD_MS);
    return { ...reading, ahead: this.#relay.aheadOf(box.question) };
  }

  stop(key: string): void {
    this.#drop(this.#boxOf(key));
  }

  join(join: Join): string {
    const now = Date.now();
    this.#machines.check(join, now);
    this.#courier.leave(join.machine);
    const { pass } = this.#machines.open(join.machine, now);
    this.#due.joined(join.machine);
    this.#courier.free(join.machine);
    return pass;
  }

  async exchange({ pass, turn, tells }: Turn): Promise<ToMachine[]> {
    const session = this.#machines.withPass(pass);
    session.heardAt = Date.now();
    return session.onTurn(turn, async () => {
      for (const tell of tells) await this.#hear(session.machine, tell);
      return session.nextOrders(this.#owed.owesAny(session.machine) ? 0 : LONGEST_HOLD_MS);
    });
  }

  sweep(): void {
    const now = Date.now();
    for (const debt of this.#owed.overdue(now)) this.#hearing(debt).late(debt);
    for (const machine of this.#machines.silent(now)) this.#courier.leave(machine);
    for (const box of this.#boxes.outOfTime(now)) this.#drop(box);
  }

  #hearing(debt: Debt): Hearing {
    return this.#tester.isAbout(debt) ? this.#tester : this.#asked;
  }

  async #hear(machine: string, tell: FromMachine): Promise<void> {
    const debt = { machine, question: tell.question };
    const owed = this.#owed.whatOwes(debt);
    if (owed === null) return;
    const hearing = this.#hearing(debt);
    const isWriting = (tell.tell === "started" && owed.tell === "start") || (tell.tell === "piece" && owed.tell === "piece");
    if (isWriting) {
      this.#owed.expect(debt, { tell: "piece" }, Date.now() + BETWEEN_PIECES_MS);
      return hearing.wrote(debt, tell);
    }
    if (tell.tell === "written" && owed.tell === "piece") return hearing.ended(debt, "written");
    if (tell.tell === "refused" && owed.tell !== "signature") return hearing.ended(debt, "refused");
    if (tell.tell !== "signed" || owed.tell !== "signature") return hearing.late(debt);
    if (tell.attempt === owed.attempt) await hearing.signed(debt, tell.attempt, signedBy(machine, tell));
  }

  #boxOf(key: string): AnswerBox {
    const box = this.#boxes.withKey(key);
    if (box === undefined) throw new PrivateRefusal("box");
    return box;
  }

  #drop(box: AnswerBox): void {
    this.#courier.follow(this.#relay.cancel(box.question));
    this.#boxes.forget(box);
  }
}
