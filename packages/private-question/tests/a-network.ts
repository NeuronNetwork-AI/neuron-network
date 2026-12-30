import type { Bytes } from "../bytes.ts";
import { textBytes } from "../bytes.ts";
import { AgreedAnswer, AnswerStream, acceptAnswer, lockQuestion, makeMachineKeys, openQuestion, signAnswer } from "../index.ts";
import type { Accepted, AnswerKeys, ApprovedMachine, LockedQuestion, MachineKeys, PrivateQuestion, Written } from "../index.ts";
import { fingerprintsOf } from "../receipt/index.ts";
import type { RegistryEntry } from "../receipt/index.ts";
import type { NoAnswer, Order } from "../relay/index.ts";
import { PrivateRelay } from "../relay/index.ts";
import { found } from "../../../tests/shared/found.ts";
import { closing, startOf } from "./a-pair.ts";
import { ANSWERED_AT, entryFor } from "./a-receipt.ts";
import type { Signer } from "./a-receipt.ts";
import { GROUP } from "./a-signature.ts";

type Speaker = Signer & { readonly locks: MachineKeys; says: string };
type Writing = { readonly machine: string; readonly stream: AnswerStream; readonly written: Written; stalled: boolean };

const sealedMachine = async (signer: Signer, says: string): Promise<{ speaker: Speaker; listed: ApprovedMachine }> => {
  const { keys, publicKey } = await makeMachineKeys();
  return { speaker: { ...signer, locks: keys, says }, listed: { id: signer.machine, key: publicKey } };
};

export class Network {
  readonly relay = new PrivateRelay(10_000_000);
  readonly passedOn: Bytes[] = [];
  readonly orders: Order[] = [];
  shown = "";
  accepted: Accepted | null = null;
  noAnswer: NoAnswer | null = null;
  readonly #speakers: ReadonlyMap<string, Speaker>;
  readonly #listed: readonly ApprovedMachine[];
  readonly #registry: readonly RegistryEntry[];
  readonly #writing = new Map<string, Writing>();
  #answer: AgreedAnswer | null = null;
  #question: { asked: { question: PrivateQuestion; sent: Bytes }; locked: LockedQuestion; answerKeys: AnswerKeys } | null = null;

  private constructor(made: readonly { speaker: Speaker; listed: ApprovedMachine }[]) {
    this.#speakers = new Map(made.map(({ speaker }) => [speaker.machine, speaker]));
    this.#listed = made.map(({ listed }) => listed);
    this.#registry = GROUP.map((signer) => entryFor(signer));
  }

  static async open(says: string): Promise<Network> {
    return new Network(await Promise.all(GROUP.map((signer) => sealedMachine(signer, says))));
  }

  get writers(): readonly string[] {
    return [...this.#writing.keys()];
  }

  makeSay(machine: string, says: string): void {
    found(this.#speakers.get(machine)).says = says;
  }

  stall(machine: string): void {
    found(this.#writing.get(machine)).stalled = true;
  }

  async ask(question: PrivateQuestion): Promise<void> {
    const { locked, sent, answerKeys } = await lockQuestion(question, this.#listed);
    this.#question = { asked: { question, sent }, locked, answerKeys };
    this.#answer = null;
    this.shown = "";
    const group = locked.openings.map(({ machine }) => machine);
    await this.follow(this.relay.ask({ id: locked.fingerprint, group, bytes: locked.body.length }));
  }

  async tick(): Promise<void> {
    for (const { machine, stream, stalled } of [...this.#writing.values()]) {
      const piece = stalled ? null : await stream.next();
      if (piece !== null) await this.#passOn(machine, piece);
      else if (!stalled) await this.follow(this.relay.written(found(this.#question).locked.fingerprint, machine, ANSWERED_AT));
    }
  }

  async follow(orders: readonly Order[]): Promise<void> {
    for (const order of orders) {
      this.orders.push(order);
      await this.#carryOut(order);
    }
  }

  async #passOn(machine: string, piece: Bytes): Promise<void> {
    this.passedOn.push(piece);
    const answer = found(this.#answer);
    if (answer.machines.includes(machine)) this.shown += await answer.read(machine, piece);
  }

  async #carryOut(order: Order): Promise<void> {
    if (order.do === "answer") await this.#start(order.machines);
    if (order.do === "stop") for (const machine of order.machines) this.#writing.delete(machine);
    if (order.do === "check-again") [this.#answer, this.shown] = [null, ""];
    if (order.do === "tell-no-answer") this.noAnswer = order.why;
    if (order.do === "sign") await this.#sign(order);
    if (order.do === "deliver") await this.#accept(order);
  }

  async #start(machines: readonly string[]): Promise<void> {
    const replaced = this.#answer?.machines.find((machine) => !this.#writing.has(machine));
    const starts = await Promise.all(machines.map((machine) => this.#write(machine)));
    const [one, other] = starts.map(startOf);
    if (other === undefined) found(this.#answer).replace(found(replaced), found(one));
    else this.#answer = new AgreedAnswer(found(this.#question).answerKeys, [found(one), other]);
  }

  async #write(machine: string): Promise<Writing> {
    const { locks, says } = found(this.#speakers.get(machine));
    const inMachine = await openQuestion(found(this.#question).locked, machine, locks);
    const stream = await AnswerStream.open(inMachine.answerKey);
    const words = textBytes(says);
    stream.write(words);
    stream.finish(closing());
    const writing = { machine, stream, stalled: false, written: { fingerprints: await fingerprintsOf(inMachine, { words, ...closing() }), model: inMachine.question.model } };
    this.#writing.set(machine, writing);
    return writing;
  }

  async #sign({ question, attempt, machines, at }: Extract<Order, { do: "sign" }>): Promise<void> {
    const group = found(this.#question).locked.openings.map(({ machine }) => machine);
    for (const machine of machines) {
      const { written } = found(this.#writing.get(machine));
      const signed = await signAnswer({ machine, key: found(this.#speakers.get(machine)).key, group }, written, { machines, at }, at);
      this.#writing.delete(machine);
      await this.follow(await this.relay.signed({ question, attempt, signed: { machine, ...signed } }));
    }
  }

  async #accept({ agreed, at }: Extract<Order, { do: "deliver" }>): Promise<void> {
    const signatures = new Map(agreed.map(({ machine, signature }) => [machine, signature]));
    this.accepted = await acceptAnswer(found(this.#question).asked, found(this.#answer), { at, signatures }, this.#registry);
  }
}

