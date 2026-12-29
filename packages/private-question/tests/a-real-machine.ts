import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { Bytes } from "../bytes.ts";
import { fromBase64 } from "../bytes.ts";
import type { ApprovedMachine, LockedQuestion } from "../index.ts";
import type { Order } from "../relay/index.ts";

const bytes = z.base64().transform(fromBase64);
const question = z.string();
const attempt = z.number();
const statement = z.object({ question: bytes, answer: bytes, rest: bytes });

const readyLine = z.object({ machine: z.string(), lockKey: bytes, models: z.tuple([z.string()]) });
const news = z.discriminatedUnion("tell", [
  z.object({ tell: z.literal("started"), question, nonce: bytes }),
  z.object({ tell: z.literal("piece"), question, piece: bytes }),
  z.object({ tell: z.literal("written"), question }),
  z.object({ tell: z.literal("refused"), question }),
  z.object({ tell: z.literal("signed"), question, attempt, statement, signature: bytes }),
  z.object({ tell: z.literal("not-signed"), question, attempt, why: z.string() }),
]);

export type News = z.infer<typeof news>;
type ToMachine = Extract<Order, { do: "sign" }> | { readonly do: "answer"; readonly question: string; readonly locked: string } | { readonly do: "stop"; readonly question: string };

export class RealMachine {
  readonly id: string;
  readonly model: string;
  readonly #key: Bytes;
  readonly #process: ChildProcessWithoutNullStreams;

  private constructor(process: ChildProcessWithoutNullStreams, ready: z.infer<typeof readyLine>) {
    this.#process = process;
    this.id = ready.machine;
    this.model = ready.models[0];
    this.#key = ready.lockKey;
  }

  static async start(command: string, args: readonly string[], onNews: (machine: string, news: News) => void): Promise<RealMachine> {
    const started = spawn(command, args);
    started.stderr.pipe(process.stderr);
    const lines = createInterface({ input: started.stdout });
    const [first] = await once(lines, "line");
    const machine = new RealMachine(started, readyLine.parse(JSON.parse(first)));
    lines.on("line", (line) => onNews(machine.id, news.parse(JSON.parse(line))));
    return machine;
  }

  get listed(): ApprovedMachine {
    return { id: this.id, key: this.#key };
  }

  send(order: ToMachine): void {
    this.#process.stdin.write(`${JSON.stringify(order)}\n`);
  }

  async leave(): Promise<void> {
    const left = once(this.#process, "exit");
    this.#process.stdin.end();
    await left;
  }
}
