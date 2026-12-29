import { PrivateRelay } from "../../../packages/private-question/relay/index.ts";
import type { Join, LockedQuestion, Order, Question, WrongMark } from "../../../packages/private-question/relay/index.ts";
import { priceOf } from "../../../packages/private-question/tokens/index.ts";
import type { Failure } from "../../../packages/private-question/known/index.ts";
import { AnswerBox } from "./answer-box.ts";
import type { Reading } from "./answer-box.ts";
import { Asked } from "./asked.ts";
import { Boxes } from "./boxes.ts";
import { Courier } from "./courier.ts";
import { Due } from "./due.ts";
import { Machines } from "./machines.ts";
import { News } from "./news.ts";
import { newName } from "./new-name.ts";
import { Owed } from "./owed.ts";
import { Post } from "./post.ts";
import { PrivateRefusal } from "./refusals.ts";
import type { FromMachine, ToMachine } from "./schemas.ts";
import { Tester } from "./tester.ts";
import type { StartTrial } from "./tester.ts";

const LONGEST_HOLD_MS = 20_000;

export type PrivateRoomParts = {
  readonly listed: readonly string[];
  readonly site: string;
  readonly mostBytes: number;
  readonly startTrial: StartTrial;
  readonly onWrong: (mark: WrongMark) => void;
  readonly onFailed: (proof: Failure) => void;
};
export type Turn = { readonly pass: string; readonly turn: number; readonly tells: readonly FromMachine[] };
export class PrivateRoom {
  readonly #relay: PrivateRelay;
  readonly #boxes: Boxes;
  readonly #owed = new Owed();
  readonly #due = new Due();
  readonly #machines: Machines;
  readonly #courier: Courier;
  readonly #tester: Tester;
  readonly #news: News;

  constructor({ listed, site, mostBytes, startTrial, onWrong, onFailed }: PrivateRoomParts) {
    const [relay, boxes, owed, due] = [new PrivateRelay(mostBytes), new Boxes(mostBytes), this.#owed, this.#due];
    const machines = new Machines({ listed, site });
    const post = new Post(machines, owed);
    this.#tester = new Tester({ start: startTrial, due, post, machines, onFailed, free: (machine) => this.#courier.free(machine), putOut: (machine, why) => this.#courier.putOut(machine, why) });
    this.#courier = new Courier({ relay, boxes, machines, post, due, tester: this.#tester, onWrong });
    this.#news = new News(owed, this.#tester, new Asked({ relay, boxes, owed, due, courier: this.#courier }));
    [this.#relay, this.#boxes, this.#machines] = [relay, boxes, machines];
  }

  get machines(): number {
    return this.#machines.count;
  }

  holds(key: string, fingerprint: string): boolean {
    return this.#boxes.withKey(key)?.fingerprint === fingerprint;
  }

  ask(key: string, locked: LockedQuestion): void {
    if (this.#boxes.withKey(key) !== undefined) throw new PrivateRefusal("asked");
    this.#leave(key, locked, (question) => this.#relay.ask(question));
  }

  lockAgain(key: string, locked: LockedQuestion): void {
    const before = this.#boxOf(key);
    if (before.fingerprint === locked.fingerprint) return;
    if (before.price !== priceOf(locked)) throw new PrivateRefusal("price");
    this.#leave(key, locked, (question) => {
      const orders = this.#relay.lockedAgain(before.question, question);
      if (orders === null) throw new PrivateRefusal("asked");
      this.#boxes.forget(before);
      return orders;
    });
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
      for (const tell of tells) await this.#news.hear(session.machine, tell);
      return session.nextOrders(this.#owed.owesAny(session.machine) ? 0 : LONGEST_HOLD_MS);
    });
  }

  sweep(): void {
    const now = Date.now();
    for (const debt of this.#owed.overdue(now)) this.#news.late(debt);
    for (const machine of this.#machines.silent(now)) this.#courier.leave(machine);
    for (const box of this.#boxes.outOfTime(now)) this.#drop(box);
  }

  #leave(key: string, locked: LockedQuestion, enter: (question: Question) => Order[]): void {
    const text = JSON.stringify(locked);
    this.#boxes.makeRoom();
    const isFull = this.#boxes.isFull || !this.#relay.hasRoomFor(text.length);
    if (isFull) throw new PrivateRefusal("full");
    const group = locked.openings.map(({ machine }) => machine);
    if (!this.#machines.areListed(group)) throw new PrivateRefusal("group");
    const question = newName();
    const orders = enter({ id: question, group, bytes: text.length });
    this.#boxes.open(new AnswerBox({ key, question, fingerprint: locked.fingerprint, locked: text, price: priceOf(locked), now: Date.now() }));
    this.#courier.follow(orders);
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
