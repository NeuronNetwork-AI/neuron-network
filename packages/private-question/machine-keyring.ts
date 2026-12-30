import type { LockedQuestion } from "./locked-question.ts";
import { openQuestion } from "./machine.ts";
import type { MachineKeys } from "./suite.ts";

const KEPT_AFTER_SECONDS = 86_400;

type Kept = { readonly keys: MachineKeys; readonly until: number };

export class MachineKeyring {
  #newest: MachineKeys;
  #older: readonly Kept[] = [];

  constructor(keys: MachineKeys) {
    this.#newest = keys;
  }

  replace(keys: MachineKeys, now: number): void {
    this.dropOld(now);
    this.#older = [{ keys: this.#newest, until: now + KEPT_AFTER_SECONDS }, ...this.#older];
    this.#newest = keys;
  }

  dropOld(now: number): void {
    this.#older = this.#older.filter(({ until }) => now < until);
  }

  async open(locked: LockedQuestion, machine: string, now: number): ReturnType<typeof openQuestion> {
    this.dropOld(now);
    const withNewest = openQuestion(locked, machine, this.#newest);
    const withOlder = this.#older.map(({ keys }) => openQuestion(locked, machine, keys));
    return Promise.any([withNewest, ...withOlder]).catch(() => withNewest);
  }
}
