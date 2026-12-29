import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { Order } from "../relay/index.ts";

const base64 = z.base64();
const question = z.string();
const attempt = z.int();
const statement = z.object({ question: base64, answer: base64, rest: base64 });

const readyLine = z.object({ tell: z.literal("ready"), machine: z.string(), lockKey: base64, models: z.tuple([z.string()]) });
const news = z.discriminatedUnion("tell", [
  z.object({ tell: z.literal("started"), question, nonce: base64 }),
  z.object({ tell: z.literal("piece"), question, piece: base64 }),
  z.object({ tell: z.literal("written"), question }),
  z.object({ tell: z.literal("refused"), question }),
  z.object({ tell: z.literal("signed"), question, attempt, statement, signature: base64 }),
  z.object({ tell: z.literal("not-signed"), question }),
]);
const joined = z.object({ tell: z.literal("joined"), at: z.int(), signature: base64 });
const line = z.union([news, joined]);

export type News = z.infer<typeof news>;
export type Joined = z.infer<typeof joined>;
export type Listed = Pick<z.infer<typeof readyLine>, "machine" | "lockKey"> & { readonly model: string };
export type Work = Extract<Order, { do: "sign" }> | { readonly do: "answer"; readonly question: string; readonly locked: string } | { readonly do: "stop"; readonly question: string };

export class MachineProgram {
  readonly listed: Listed;
  readonly left: Promise<unknown>;
  readonly #process: ChildProcessWithoutNullStreams;
  #onNews: (news: News) => void = () => undefined;
  #onJoined: (joined: Joined) => void = () => undefined;

  private constructor(process: ChildProcessWithoutNullStreams, { machine, lockKey, models: [model] }: z.infer<typeof readyLine>) {
    this.#process = process;
    this.left = once(process, "exit");
    this.listed = { machine, lockKey, model };
  }

  static async start(command: string, args: readonly string[]): Promise<MachineProgram> {
    const started = spawn(command, args);
    started.stderr.pipe(process.stderr);
    const lines = createInterface({ input: started.stdout });
    const first = await Promise.race([once(lines, "line"), once(lines, "close")]);
    if (first[0] === undefined) throw new Error(`${command} ended before it was ready`);
    const program = new MachineProgram(started, readyLine.parse(JSON.parse(first[0])));
    lines.on("line", (text) => {
      const told = line.parse(JSON.parse(text));
      if (told.tell === "joined") program.#onJoined(told);
      else program.#onNews(told);
    });
    return program;
  }

  listen(onNews: (news: News) => void): void {
    this.#onNews = onNews;
  }

  send(work: Work): void {
    this.#write(work);
  }

  async join(site: string, at: number): Promise<Joined> {
    const answer = new Promise<Joined>((resolve) => (this.#onJoined = resolve));
    this.#write({ do: "join", site, at });
    return answer;
  }

  async leave(): Promise<void> {
    this.#process.stdin.end();
    await this.left;
  }

  #write(order: object): void {
    this.#process.stdin.write(`${JSON.stringify(order)}\n`);
  }
}
