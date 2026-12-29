import { isJoinSigned } from "../../../packages/private-question/relay/index.ts";
import type { Join } from "../../../packages/private-question/relay/index.ts";
import { PrivateRefusal } from "./refusals.ts";
import { Session } from "./session.ts";

const CLOCKS_APART_SECONDS = 60;
const REST_MS = 60_000;
const SILENCE_MS = 60_000;
const SECOND_MS = 1000;

export class Machines {
  readonly #listed: ReadonlySet<string>;
  readonly #site: string;
  readonly #byMachine = new Map<string, Session>();
  readonly #byPass = new Map<string, Session>();
  readonly #lastJoin = new Map<string, number>();
  readonly #restUntil = new Map<string, number>();
  readonly #needTest = new Set<string>();

  constructor({ listed, site }: { listed: readonly string[]; site: string }) {
    this.#listed = new Set(listed);
    this.#site = site;
  }

  get count(): number {
    return this.#byMachine.size;
  }

  areListed(machines: readonly string[]): boolean {
    return machines.every((machine) => this.#listed.has(machine));
  }

  check(join: Join, now: number): void {
    const { machine, at } = join;
    if (!this.#listed.has(machine)) throw new PrivateRefusal("not-listed");
    const isOnTime = Math.abs(now / SECOND_MS - at) <= CLOCKS_APART_SECONDS;
    const isLater = at > (this.#lastJoin.get(machine) ?? 0);
    const isGenuine = isOnTime && isLater && isJoinSigned(this.#site, join);
    if (!isGenuine) throw new PrivateRefusal("not-signed");
    this.#lastJoin.set(machine, at);
    if (this.#needTest.has(machine)) throw new PrivateRefusal("needs-a-test");
    if (now < (this.#restUntil.get(machine) ?? 0)) throw new PrivateRefusal("resting");
  }

  open(machine: string, now: number): Session {
    const session = new Session(machine, now);
    this.#byMachine.set(machine, session);
    this.#byPass.set(session.pass, session);
    return session;
  }

  withPass(pass: string): Session {
    const session = this.#byPass.get(pass);
    if (session === undefined) throw new PrivateRefusal("pass");
    return session;
  }

  of(machine: string): Session | undefined {
    return this.#byMachine.get(machine);
  }

  leave(machine: string): void {
    const session = this.#byMachine.get(machine);
    if (session === undefined) return;
    this.#byMachine.delete(machine);
    this.#byPass.delete(session.pass);
    session.close();
  }

  rest(machine: string, now: number): void {
    this.leave(machine);
    this.#restUntil.set(machine, now + REST_MS);
  }

  keepOut(machine: string): void {
    this.leave(machine);
    this.#needTest.add(machine);
  }

  silent(now: number): string[] {
    return [...this.#byMachine.values()].filter(({ heardAt }) => now - heardAt > SILENCE_MS).map(({ machine }) => machine);
  }
}
