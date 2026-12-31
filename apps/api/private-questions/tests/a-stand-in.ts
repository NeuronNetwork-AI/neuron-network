import { ed25519 } from "@noble/curves/ed25519";
import { createHash } from "node:crypto";
import type { PrivateRoom } from "../private-room.ts";
import type { FromMachine, ToMachine } from "../schemas.ts";
import { aLockedQuestion, hash, joinFor, keyOf, LISTED, NONCE, PIECE } from "./a-listed-machine.ts";

export const TEST_LETTER = "t";
const A_TEST = JSON.stringify(aLockedQuestion(TEST_LETTER));

export async function until(isSo: () => boolean): Promise<void> {
  for (let tries = 0; !isSo(); tries += 1) {
    if (tries > 2000) throw new Error(`never came: ${isSo}`);
    await new Promise(setImmediate);
  }
}

export class Names {
  readonly #byFingerprint = new Map<string, string>();
  readonly #fingerprints = new Map<string, string>();

  learn(order: ToMachine): void {
    if (order.do !== "answer") return;
    const { fingerprint } = JSON.parse(order.locked) as { fingerprint: string };
    this.#byFingerprint.set(fingerprint, order.question);
    this.#fingerprints.set(order.question, fingerprint);
  }

  of(fingerprint: string): string {
    return this.#byFingerprint.get(fingerprint) ?? fingerprint;
  }

  fingerprintOf(name: string): string {
    return this.#fingerprints.get(name) ?? name;
  }
}

export class StandIn {
  readonly machine: string;
  readonly orders: ToMachine[] = [];
  refused: string | null = null;
  readonly #room: PrivateRoom;
  readonly #pass: string;
  readonly #names: Names;
  #turn = 0;
  #test: string | null = null;

  constructor(room: PrivateRoom, machine: string, names: Names) {
    this.machine = machine;
    this.#names = names;
    this.#room = room;
    this.#pass = room.join(joinFor(machine));
    this.say();
  }

  say(...tells: FromMachine[]): void {
    this.#turn += 1;
    this.sayAgain(...tells);
  }

  sayAgain(...tells: FromMachine[]): void {
    this.#exchange(tells.map((tell) => ({ ...tell, question: this.#names.of(tell.question) })));
  }

  sayOf(name: string, ...tells: FromMachine[]): void {
    this.#turn += 1;
    this.#exchange(tells.map((tell) => ({ ...tell, question: name })));
  }

  nameOf(question: string): string {
    return this.#names.of(question);
  }

  #exchange(tells: FromMachine[]): void {
    this.#room.exchange({ pass: this.#pass, turn: this.#turn, tells }).then(
      (orders) => orders.forEach((order) => this.#take(order)),
      (error: { code: string }) => (this.refused = error.code),
    );
  }

  #passTest(order: ToMachine): void {
    const question = order.question;
    if (order.do === "answer") this.sayOf(question, { tell: "started", question, nonce: NONCE }, { tell: "written", question });
    if (order.do === "sign") this.sayOf(question, { tell: "signed", question, attempt: 0, statement: { question: NONCE, answer: NONCE, rest: NONCE }, signature: "" });
  }

  #take(order: ToMachine): void {
    if (order.do === "answer" && order.locked === A_TEST) this.#test = order.question;
    if (order.question === this.#test) return this.#passTest(order);
    this.#names.learn(order);
    this.orders.push({ ...order, question: this.#names.fingerprintOf(order.question) });
  }

  ordersTo(what: ToMachine["do"]): string[] {
    return this.orders.filter((order) => order.do === what).map(({ question }) => question);
  }

  async write(question: string, pieces = 1): Promise<void> {
    await until(() => this.ordersTo("answer").includes(question));
    const written = Array.from({ length: pieces }, () => ({ tell: "piece" as const, question, piece: PIECE }));
    this.say({ tell: "started", question, nonce: NONCE }, ...written, { tell: "written", question });
  }

  async sign(answer: string): Promise<void> {
    await until(() => this.orders.at(-1)?.do === "sign");
    const order = this.orders.at(-1);
    if (order?.do === "sign") this.signFor(order.attempt, answer, order.question);
  }

  signFor(attempt: number, answer: string, question: string): void {
    const leaf = createHash("sha256").update(`neuron-private-receipt-v1 leaf${"q".repeat(32)}${answer.repeat(32)}${"r".repeat(32)}`).digest();
    const signed = Buffer.concat([Buffer.from("neuron-private-receipt-v1 signature"), leaf]);
    const signature = Buffer.from(ed25519.sign(signed, keyOf(LISTED.indexOf(this.machine) + 1))).toString("base64");
    const statement = { question: hash("q"), answer: hash(answer), rest: hash("r") };
    this.say({ tell: "signed", question, attempt, statement, signature });
  }
}

export async function answer([one, other]: readonly StandIn[], id: string, [first, second]: readonly [string, string]): Promise<void> {
  if (!one || !other) throw new Error("needs two machines");
  await one.write(id);
  await other.write(id);
  await one.sign(first);
  await other.sign(second);
}
