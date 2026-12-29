import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { fromBase64 } from "../bytes.ts";
import { AgreedAnswer, acceptAnswer, lockQuestion } from "../index.ts";
import type { Accepted, AnswerKeys, AnswerStart, LockedQuestion, PrivateQuestion } from "../index.ts";
import type { RegistryEntry } from "../receipt/index.ts";
import type { NoAnswer, Order } from "../relay/index.ts";
import { PrivateRelay } from "../relay/index.ts";
import { MachineProgram } from "../machine-link/program.ts";
import type { News } from "../machine-link/program.ts";
import { makeMachines } from "./a-question.ts";

const DAY = 86_400;
const OTHERS_IN_THE_GROUP = 6;
const seconds = (): number => Math.floor(Date.now() / 1000);

export type Program = { readonly command: string; readonly args: readonly string[] };
export type Outcome = { readonly shown: string; readonly accepted: Accepted | null; readonly noAnswer: NoAnswer | null };
type Told = { readonly machine: string; readonly news: News };
type Sent = { readonly asked: { question: PrivateQuestion; sent: Bytes }; readonly locked: LockedQuestion; readonly answerKeys: AnswerKeys };

export class RealNetwork {
  readonly passedOn: Bytes[] = [];
  readonly #relay = new PrivateRelay(10_000_000);
  readonly #told: Told[] = [];
  readonly #machines = new Map<string, MachineProgram>();
  #wake: () => void = () => undefined;
  #sent: Sent | null = null;
  #starts: AnswerStart[] = [];
  #early: { machine: string; piece: Bytes }[] = [];
  #answer: AgreedAnswer | null = null;
  #outcome: Outcome | null = null;
  #shown = "";

  static async start(programs: readonly Program[]): Promise<RealNetwork> {
    const network = new RealNetwork();
    const started = await Promise.all(programs.map(({ command, args }) => MachineProgram.start(command, args)));
    for (const program of started) {
      const { machine } = program.listed;
      program.listen((news) => network.#hear({ machine, news }));
      network.#machines.set(machine, program);
    }
    return network;
  }

  get model(): string {
    return found([...this.#machines.values()][0]).listed.model;
  }

  async ask(question: PrivateQuestion): Promise<Outcome> {
    [this.#starts, this.#early, this.#answer, this.#outcome, this.#shown] = [[], [], null, null, ""];
    const listed = [...this.#machines.values()].map(({ listed: { machine, lockKey } }) => ({ id: machine, key: fromBase64(lockKey) }));
    const { locked, sent, answerKeys } = await lockQuestion(question, [...listed, ...(await makeMachines(OTHERS_IN_THE_GROUP))]);
    this.#sent = { asked: { question, sent }, locked, answerKeys };
    for (const machine of this.#machines.keys()) await this.#follow(this.#relay.ready(machine));
    await this.#follow(this.#relay.ask({ id: locked.fingerprint, group: locked.openings.map(({ machine }) => machine), bytes: locked.body.length }));
    while (this.#outcome === null) await this.#next();
    return this.#outcome;
  }

  async leave(): Promise<void> {
    await Promise.all([...this.#machines.values()].map((machine) => machine.leave()));
  }

  #hear(told: Told): void {
    this.#told.push(told);
    this.#wake();
  }

  async #next(): Promise<void> {
    const told = this.#told.shift();
    if (told !== undefined) return this.#take(told);
    await new Promise<void>((wake) => (this.#wake = wake));
  }

  async #take({ machine, news }: Told): Promise<void> {
    if (news.tell === "started") await this.#begin({ machine, nonce: fromBase64(news.nonce) });
    if (news.tell === "piece") await this.#read(machine, fromBase64(news.piece));
    if (news.tell === "written") await this.#follow(this.#relay.written(news.question, machine, seconds()));
    if (news.tell === "refused") await this.#follow(this.#relay.refused(news.question, machine, seconds()));
    if (news.tell === "signed") {
      const { question, attempt } = news;
      const statement = { question: fromBase64(news.statement.question), answer: fromBase64(news.statement.answer), rest: fromBase64(news.statement.rest) };
      await this.#follow(await this.#relay.signed({ question, attempt, signed: { machine, statement, signature: fromBase64(news.signature) } }));
    }
  }

  async #begin(start: AnswerStart): Promise<void> {
    this.#starts.push(start);
    const [one, other] = this.#starts;
    if (one === undefined || other === undefined) return;
    this.#answer = new AgreedAnswer(found(this.#sent).answerKeys, [one, other]);
    for (const { machine, piece } of this.#early.splice(0)) this.#shown += await this.#answer.read(machine, piece);
  }

  async #read(machine: string, piece: Bytes): Promise<void> {
    this.passedOn.push(piece);
    if (this.#answer === null) this.#early.push({ machine, piece });
    else this.#shown += await this.#answer.read(machine, piece);
  }

  async #follow(orders: readonly Order[]): Promise<void> {
    for (const order of orders) {
      const { locked } = found(this.#sent);
      if (order.do === "answer") for (const machine of order.machines) found(this.#machines.get(machine)).send({ do: "answer", question: order.question, locked: JSON.stringify(locked) });
      if (order.do === "sign") for (const machine of order.machines) found(this.#machines.get(machine)).send(order);
      if (order.do === "tell-no-answer") this.#outcome = { shown: this.#shown, accepted: null, noAnswer: order.why };
      if (order.do === "deliver") this.#outcome = { shown: this.#shown, accepted: await this.#accept(order), noAnswer: null };
    }
  }

  #accept({ agreed, at }: Extract<Order, { do: "deliver" }>): Promise<Accepted> {
    const signatures = new Map(agreed.map(({ machine, signature }) => [machine, signature]));
    const { asked } = found(this.#sent);
    const registry = [...this.#machines.keys()].map((machine): RegistryEntry => ({ machine, models: [this.model], from: at - DAY, until: at + DAY }));
    return acceptAnswer(asked, found(this.#answer), { at, signatures }, registry);
  }
}
