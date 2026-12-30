import type { TestContext } from "node:test";
import type { Failure } from "../../../../packages/private-question/known/index.ts";
import type { WrongMark } from "../../../../packages/private-question/relay/index.ts";
import { Till } from "../../../../packages/private-question/tokens/index.ts";
import { Gateway } from "../../../../packages/private-question/ways/index.ts";
import { privateLimits } from "../limits.ts";
import type { PrivateDesk } from "../open.ts";
import { PrivateRoom } from "../private-room.ts";
import type { Told } from "../schemas.ts";
import type { StartTrial } from "../tester.ts";
import { aLockedQuestion, LISTED, SITE, START_MS } from "./a-listed-machine.ts";
import { Names, StandIn, TEST_LETTER, until } from "./a-stand-in.ts";

const anEasyTrial: StartTrial = async (machine) => ({
  locked: aLockedQuestion(TEST_LETTER),
  started: async () => undefined,
  read: async () => undefined,
  signRequest: (at) => ({ machines: [machine, machine], at }),
  judge: async () => ({ passed: true }),
});

export async function aDesk({ listed = LISTED, mostBytes = 1e7, limits = privateLimits(), startTrial = anEasyTrial, onFailed = (_: Failure): unknown => undefined } = {}): Promise<PrivateDesk> {
  const [till, gateway] = await Promise.all([Till.open(Date.now()), Gateway.open(Date.now())]);
  return { room: new PrivateRoom({ listed, site: SITE, mostBytes, startTrial, onWrong: () => undefined, onFailed }), till, gateway, limits };
}

export class ARoom {
  readonly wrong: WrongMark[] = [];
  readonly failed: Failure[] = [];
  readonly room: PrivateRoom;
  readonly machines: StandIn[] = [];
  readonly #names = new Names();
  readonly #timers: TestContext["mock"]["timers"];

  constructor(t: TestContext, { mostBytes = 1e8, startTrial = anEasyTrial } = {}) {
    this.room = new PrivateRoom({ listed: LISTED, site: SITE, mostBytes, startTrial, onFailed: (proof) => this.failed.push(proof), onWrong: (mark) => this.wrong.push(mark) });
    this.#timers = t.mock.timers;
    this.#timers.enable({ apis: ["Date", "setTimeout"], now: START_MS });
  }

  join(count: number): this {
    const next = LISTED.slice(this.machines.length, this.machines.length + count);
    this.machines.push(...next.map((machine) => new StandIn(this.room, machine, this.#names)));
    return this;
  }

  joinAgain(machine: string): StandIn {
    const again = new StandIn(this.room, machine, this.#names);
    this.machines[this.machines.findIndex((one) => one.machine === machine)] = again;
    return again;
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
