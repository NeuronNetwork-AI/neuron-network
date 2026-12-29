import { rest } from "../rest.ts";
import type { MachineProgram, News, Work } from "./program.ts";
import { Refused } from "./server.ts";
import type { Server } from "./server.ts";

const TURN_EVERY_MS = 1000;
const JOIN_AGAIN_MS = 10_000;
const MOST_TELLS = 64;
const SECOND_MS = 1000;
const FOR_GOOD = "needs-a-test";

type Linked = { readonly program: Pick<MachineProgram, "listed" | "listen" | "join" | "send">; readonly server: Pick<Server, "site" | "join" | "turn">; readonly signal: AbortSignal; readonly say: (line: string) => void };

export class MachineLink {
  readonly #linked: Linked;
  #tells: News[] = [];
  #answering: string | null = null;

  constructor(linked: Linked) {
    this.#linked = linked;
    linked.program.listen((news) => this.#hear(news));
  }

  async run(): Promise<void> {
    const { say, signal } = this.#linked;
    while (!signal.aborted) {
      try {
        await this.#takeTurns();
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof Refused && error.code === FOR_GOOD) throw error;
        say(`joining again: ${error instanceof Error ? error.message : error}`);
        await rest(JOIN_AGAIN_MS, signal);
      }
    }
  }

  async #takeTurns(): Promise<void> {
    const { program, server, signal, say } = this.#linked;
    this.#startOver();
    const pass = await server.join(program.listed.machine, await program.join(server.site, Math.floor(Date.now() / SECOND_MS)));
    say(`joined ${server.site}`);
    for (let turn = 1; !signal.aborted; turn += 1) {
      const next = rest(TURN_EVERY_MS, signal);
      const orders = await server.turn({ pass, turn, tells: this.#tells.splice(0, MOST_TELLS) });
      for (const order of orders) this.#carryOut(order);
      await next;
    }
  }

  #hear(news: News): void {
    const hasEnded = news.tell === "written" || news.tell === "refused";
    if (hasEnded && news.question === this.#answering) this.#answering = null;
    this.#tells.push(news);
  }

  #startOver(): void {
    if (this.#answering !== null) this.#carryOut({ do: "stop", question: this.#answering });
    this.#tells = [];
  }

  #carryOut(work: Work): void {
    if (work.do === "answer") this.#answering = work.question;
    if (work.do === "stop" && work.question === this.#answering) this.#answering = null;
    this.#linked.program.send(work);
  }
}
