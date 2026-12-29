import { randomBytes } from "node:crypto";
import { fromBase64, PrivateRelay } from "../../../packages/private-question/relay/index.ts";
import type { Join, LockedQuestion, WrongMark } from "../../../packages/private-question/relay/index.ts";
import { AnswerBox } from "./answer-box.ts";
import type { Reading } from "./answer-box.ts";
import { Boxes } from "./boxes.ts";
import { Courier } from "./courier.ts";
import { Machines } from "./machines.ts";
import { Owed } from "./owed.ts";
import { PrivateRefusal } from "./refusals.ts";
import type { FromMachine, ToMachine } from "./schemas.ts";

const LARGEST_ANSWER = 16 * 1024 * 1024;
const LONGEST_HOLD_MS = 20_000;
const BETWEEN_PIECES_MS = 10_000;
const SECOND_MS = 1000;
const NAME_BYTES = 32;

export type PrivateRoomParts = { readonly listed: readonly string[]; readonly site: string; readonly mostBytes: number; readonly onWrong: (mark: WrongMark) => void };
export type Turn = { readonly pass: string; readonly turn: number; readonly tells: readonly FromMachine[] };
type Signing = Extract<FromMachine, { tell: "signed" }>;

const PIECE = { tell: "piece" } as const;
const newName = (): string => randomBytes(NAME_BYTES).toString("base64");

export class PrivateRoom {
  readonly #relay: PrivateRelay;
  readonly #boxes: Boxes;
  readonly #owed = new Owed();
  readonly #machines: Machines;
  readonly #courier: Courier;

  constructor({ listed, site, mostBytes, onWrong }: PrivateRoomParts) {
    this.#relay = new PrivateRelay(mostBytes);
    this.#boxes = new Boxes(mostBytes);
    this.#machines = new Machines({ listed, site });
    this.#courier = new Courier({ relay: this.#relay, boxes: this.#boxes, machines: this.#machines, owed: this.#owed, onWrong });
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
    for (const { machine, question } of this.#owed.overdue(now)) this.#late(machine, question);
    for (const machine of this.#machines.silent(now)) this.#courier.leave(machine);
    for (const box of this.#boxes.outOfTime(now)) this.#drop(box);
  }

  async #hear(machine: string, tell: FromMachine): Promise<void> {
    const { question } = tell;
    const owed = this.#owed.whatOwes({ machine, question });
    if (owed === null) return;
    const owes = owed.tell;
    if (tell.tell === "started" && owes === "start") return this.#pass(machine, question, { tell: "started", machine, nonce: tell.nonce });
    if (tell.tell === "piece" && owes === "piece") return this.#pass(machine, question, { tell: "piece", machine, piece: tell.piece });
    if (tell.tell === "written" && owes === "piece") return this.#ended(machine, question, "written");
    if (tell.tell === "refused" && owes !== "signature") return this.#ended(machine, question, "refused");
    if (tell.tell === "signed" && owed.tell === "signature") return this.#signed(machine, tell, owed.attempt);
    this.#late(machine, question);
  }

  #pass(machine: string, question: string, told: Parameters<Boxes["tell"]>[1]): void {
    const written = this.#boxes.about(question)?.bytesFrom(machine) ?? 0;
    if (written > LARGEST_ANSWER) return this.#late(machine, question);
    this.#owed.expect({ machine, question }, PIECE, Date.now() + BETWEEN_PIECES_MS);
    this.#boxes.tell(question, told);
  }

  #ended(machine: string, question: string, how: "written" | "refused"): void {
    this.#owed.settle({ machine, question });
    this.#courier.follow(this.#relay[how](question, machine, Math.floor(Date.now() / SECOND_MS)));
    const session = this.#machines.of(machine);
    session?.ended(how);
    if (session?.refusesEverything) return this.#courier.rest(machine);
    this.#courier.free(machine);
  }

  async #signed(machine: string, { question, attempt, statement, signature }: Signing, awaited: number): Promise<void> {
    if (attempt !== awaited) return;
    this.#owed.settle({ machine, question });
    const words = { question: fromBase64(statement.question), answer: fromBase64(statement.answer), rest: fromBase64(statement.rest) };
    this.#courier.follow(await this.#relay.signed({ question, attempt, signed: { machine, statement: words, signature: fromBase64(signature) } }));
  }

  #late(machine: string, question: string): void {
    this.#owed.settle({ machine, question });
    this.#courier.follow(this.#relay.late(question, machine));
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
