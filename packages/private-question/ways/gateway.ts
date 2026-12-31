import type { Bytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import { makeMachineKeys } from "../machine.ts";
import type { MachineKeys } from "../suite.ts";
import { suite } from "../suite.ts";
import { openRequest } from "./envelope.ts";
import type { Answer, Request } from "./message.ts";
import { readRequest, writeAnswer } from "./message.ts";
import { writeWayIn } from "./way-in.ts";

const LONGEST_KEY_MS = 86_400_000;
const KEY_IDS = 256;

type Lock = { readonly keyId: number; readonly keys: MachineKeys; readonly wayIn: Bytes; readonly since: number };
export type Arrived = { readonly request: Request; readonly answerWith: (answer: Answer) => Promise<Bytes> };

async function newLock(keyId: number, since: number): Promise<Lock> {
  const { keys, publicKey } = await makeMachineKeys();
  return { keyId, keys, wayIn: writeWayIn({ keyId, publicKey }), since };
}

export class Gateway {
  #now: Lock;
  #before: Lock | null = null;

  private constructor(first: Lock) {
    this.#now = first;
  }

  static async open(now: number): Promise<Gateway> {
    return new Gateway(await newLock(0, now));
  }

  get wayIn(): Bytes {
    return this.#now.wayIn;
  }

  async receive(sealed: Bytes): Promise<Arrived> {
    const lock = [this.#now, this.#before].find((candidate) => candidate?.keyId === sealed[0]);
    if (!lock) throw new PrivateQuestionError("damaged");
    const { request, sealAnswer } = await openRequest(suite, lock, sealed);
    return { request: readRequest(request), answerWith: (answer) => sealAnswer(writeAnswer(answer)) };
  }

  async changeKeyIfDue(now: number): Promise<void> {
    if (now - this.#now.since < LONGEST_KEY_MS) return;
    const next = await newLock((this.#now.keyId + 1) % KEY_IDS, now);
    [this.#before, this.#now] = [this.#now, next];
  }
}
