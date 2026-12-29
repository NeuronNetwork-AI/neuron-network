import { ed25519 } from "@noble/curves/ed25519";
import type { TestContext } from "node:test";
import { createHash } from "node:crypto";
import { Till } from "../../../../packages/private-question/tokens/index.ts";
import { Gateway } from "../../../../packages/private-question/ways/index.ts";
import type { WrongMark } from "../../../../packages/private-question/relay/index.ts";
import type { PrivateDesk } from "../open.ts";
import { privateLimits } from "../limits.ts";
import { PrivateRoom } from "../private-room.ts";
import type { FromMachine, Told, ToMachine } from "../schemas.ts";

export const SITE = "https://site.test";
export const START_MS = 1_800_000_000_000;
export const PIECE = "A".repeat(362) + "==";
export const NONCE = `${"B".repeat(43)}=`;

const hash = (letter: string): string => Buffer.alloc(32, letter).toString("base64");
const keyOf = (seed: number): Uint8Array => new Uint8Array(32).fill(seed);
const nameOf = (seed: number): string => Buffer.from(ed25519.getPublicKey(keyOf(seed))).toString("hex");

export const LISTED = Array.from({ length: 10 }, (_, at) => nameOf(at + 1));
export const askersKey = (letter: string): string => letter.repeat(43);
export const aLockedQuestion = (letter = "q", group: readonly string[] = LISTED.slice(0, 8)) => ({
  suite: "a lock",
  openings: group.map((machine) => ({ machine, exchange: "", wrappedKey: "" })),
  fingerprint: hash(letter),
  body: "",
});

export async function aDesk({ listed = LISTED, mostBytes = 1e7, limits = privateLimits() } = {}): Promise<PrivateDesk> {
  const [till, gateway] = await Promise.all([Till.open(Date.now()), Gateway.open(Date.now())]);
  return { room: new PrivateRoom({ listed, site: SITE, mostBytes, onWrong: () => undefined }), till, gateway, limits };
}

export function joinFor(machine: string, { at = Date.now() / 1000, site = SITE, signer = machine } = {}) {
  const time = Buffer.alloc(8);
  time.writeBigUInt64LE(BigInt(Math.floor(at)));
  const words = Buffer.concat([Buffer.from("neuron-private-machine-v1 join"), time, Buffer.from(site)]);
  const signature = new Uint8Array(ed25519.sign(words, keyOf(LISTED.indexOf(signer) + 1)));
  return { machine, at: Math.floor(at), signature };
}

export async function until(isSo: () => boolean): Promise<void> {
  for (let tries = 0; !isSo(); tries += 1) {
    if (tries > 2000) throw new Error(`never came: ${isSo}`);
    await new Promise(setImmediate);
  }
}

class Names {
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

  #take(order: ToMachine): void {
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

export class ARoom {
  readonly wrong: WrongMark[] = [];
  readonly room: PrivateRoom;
  readonly machines: StandIn[] = [];
  readonly #names = new Names();
  readonly #timers: TestContext["mock"]["timers"];

  constructor(t: TestContext, mostBytes = 1e8) {
    this.room = new PrivateRoom({ listed: LISTED, site: SITE, mostBytes, onWrong: (mark) => this.wrong.push(mark) });
    this.#timers = t.mock.timers;
    this.#timers.enable({ apis: ["Date", "setTimeout"], now: START_MS });
  }

  join(count: number): this {
    const next = LISTED.slice(this.machines.length, this.machines.length + count);
    this.machines.push(...next.map((machine) => new StandIn(this.room, machine, this.#names)));
    return this;
  }

  pass(seconds: number): void {
    this.#timers.tick(seconds * 1000);
    this.room.sweep();
  }

  async writersOf(question: string, count = 2): Promise<StandIn[]> {
    const writers = () => this.machines.filter((machine) => machine.ordersTo("answer").includes(question));
    await until(() => writers().length === count);
    return writers();
  }

  async told(key: string): Promise<Told[]> {
    return (await this.room.read(key, 0)).told;
  }

  async whole(key: string): Promise<Told[]> {
    const told: Told[] = [];
    for (let reading = await this.room.read(key, 0); ; reading = await this.room.read(key, told.length)) {
      told.push(...reading.told);
      if (reading.ended) return told;
    }
  }
}
