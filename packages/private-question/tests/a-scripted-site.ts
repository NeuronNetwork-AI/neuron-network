import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { found } from "../../../tests/shared/found.ts";
import { askPrivately, Purse, straightTo, trustingTheSite } from "../ask/index.ts";
import type { Step } from "../ask/index.ts";
import { fromBase64, textBytes, toBase64 } from "../bytes.ts";
import { AnswerStream, openQuestion, signAnswer } from "../index.ts";
import type { PrivateQuestion } from "../index.ts";
import { fingerprintsOf } from "../receipt/index.ts";
import type { Entry } from "../registry/index.ts";
import { Till } from "../tokens/index.ts";
import { closing } from "./a-pair.ts";
import { aQuestion, makeMachines } from "./a-question.ts";
import type { Machine } from "./a-question.ts";
import { ANSWERED_AT, entryFor } from "./a-receipt.ts";
import { GROUP, NAMES } from "./a-signature.ts";

type Told = Readonly<Record<string, unknown>>;
type InMachine = Awaited<ReturnType<typeof openQuestion>>;
export type Reply = { readonly status?: number; readonly body: object };
export type Play = (desk: Desk) => Promise<Reply[]>;

export const reading = (told: readonly Told[], ahead: number | null = null): Reply => ({ body: { told, ahead, next: 0, ended: false } });
export const refusal = (status: number, error: string): Reply => ({ status, body: { error, message: `It said ${error}.` } });

class Writer {
  readonly machine: string;
  readonly started: Told;
  readonly #stream: AnswerStream;

  constructor(machine: string, stream: AnswerStream) {
    [this.machine, this.#stream] = [machine, stream];
    this.started = { tell: "started", machine, nonce: toBase64(stream.nonce) };
  }

  get left(): Told {
    return { tell: "left", machine: this.machine };
  }

  async says(words: string): Promise<Told> {
    this.#stream.write(textBytes(words));
    return this.#piece();
  }

  async ends(): Promise<Told> {
    this.#stream.finish(closing());
    return this.#piece();
  }

  async #piece(): Promise<Told> {
    return { tell: "piece", machine: this.machine, piece: toBase64(found(await this.#stream.next())) };
  }
}

export class Desk {
  readonly #machines: readonly Machine[];
  readonly #locked: unknown;

  constructor(machines: readonly Machine[], locked: unknown) {
    [this.#machines, this.#locked] = [machines, locked];
  }

  async writer(at: number): Promise<Writer> {
    return new Writer(found(NAMES[at]), await AnswerStream.open((await this.#open(at)).answerKey));
  }

  async signedBy(pair: readonly [number, number], says: string): Promise<Told> {
    const machines = [found(NAMES[pair[0]]), found(NAMES[pair[1]])] as const;
    const signatures = pair.map(async (at) => {
      const inMachine = await this.#open(at);
      const written = { fingerprints: await fingerprintsOf(inMachine, { words: textBytes(says), ...closing() }), model: inMachine.question.model };
      const { signature } = await signAnswer({ ...found(GROUP[at]), group: NAMES }, written, { machines, at: ANSWERED_AT }, ANSWERED_AT);
      return { machine: found(NAMES[at]), signature: toBase64(signature) };
    });
    return { tell: "answered", at: ANSWERED_AT, signatures: await Promise.all(signatures) };
  }

  async asked(): Promise<PrivateQuestion> {
    return (await this.#open(0)).question;
  }

  #open(at: number): Promise<InMachine> {
    return openQuestion(this.#locked, found(NAMES[at]), found(this.#machines[at]).keys);
  }
}

const listed = ({ key }: Machine, at: number): Entry => ({ ...entryFor(found(GROUP[at])), key, measurement: "", provider: 1, dataCenter: 1, hasEnded: false });

export async function askAt(t: TestContext, plays: readonly Play[], { signal = new AbortController().signal, refusedAsks = [] as Reply[], refusedLocks = [] as Reply[], question = aQuestion() } = {}) {
  const machines = await makeMachines(8);
  const till = await Till.open(ANSWERED_AT);
  const posts: { name: string; body: Record<string, unknown>; token: string | undefined }[] = [];
  let replies: Reply[] = [];
  let asked = 0;
  const answerTo = async (name: string, body: Record<string, unknown>): Promise<Reply> => {
    if (name === "till") return { body: { key: toBase64(till.key) } };
    if (name === "tokens") return { body: { response: toBase64(await till.sign(fromBase64(String(body["request"])))) } };
    if (name === "stop") return { body: { stopped: true } };
    if (name === "read") return found(replies.shift());
    const refused = (name === "lock-again" ? refusedLocks : refusedAsks).shift();
    if (refused) return refused;
    replies = await found(plays[asked++])(new Desk(machines, body["locked"]));
    return { body: { kept: true } };
  };
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const [name, body] = [(req.url ?? "").replace("/feed/private/", ""), JSON.parse(text)];
    posts.push({ name, body, token: req.headers.authorization });
    const reply = await answerTo(name, body);
    res.writeHead(reply.status ?? 200).end(JSON.stringify(reply.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => void server.close());
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const way = straightTo(site);
  const purse = new Purse(way, trustingTheSite);
  const approved = machines.map(listed);
  return { posts, till, purse, way, approved, steps: askPrivately({ way, purse, question, approved, signal }) };
}

export async function twoSay(desk: Desk, [one, other]: readonly [number, number], says: string): Promise<Told[]> {
  const [first, second] = [await desk.writer(one), await desk.writer(other)];
  return [first.started, await first.says(says), await first.ends(), second.started, await second.says(says), await second.ends()];
}

export async function all(steps: AsyncIterable<Step>): Promise<Step[]> {
  const taken: Step[] = [];
  for await (const step of steps) if (step.step !== "left") taken.push(step);
  return taken;
}
