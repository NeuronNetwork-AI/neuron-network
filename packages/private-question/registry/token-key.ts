import type { Bytes } from "../bytes.ts";
import { fromBase64, sameBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { Service } from "./service.ts";
import { listTokenKeys } from "./service.ts";
import { differentServices, whatCameBack } from "./several-services.ts";

type TokenKey = { readonly key: Bytes; readonly from: number; readonly until: number; readonly hasEnded: boolean };

const KEY_AT = 8;
const FROM_AT = 40;
const UNTIL_AT = 48;
const ENDED_AT = 56;
const LENGTH = 57;
const CLOCKS_APART_SECS = 300;

function readTokenKey(account: Bytes): TokenKey | null {
  if (account.length !== LENGTH) return null;
  const view = new DataView(account.buffer, account.byteOffset);
  return {
    key: account.slice(KEY_AT, FROM_AT),
    from: Number(view.getBigUint64(FROM_AT, true)),
    until: Number(view.getBigUint64(UNTIL_AT, true)),
    hasEnded: account[ENDED_AT] !== 0,
  };
}

function shownByTwo(lists: readonly ReadonlySet<string>[]): TokenKey[] {
  const all = new Set(lists.flatMap((list) => [...list]));
  const agreed = [...all].filter((account) => lists.filter((list) => list.has(account)).length >= 2);
  return agreed.flatMap((account) => readTokenKey(fromBase64(account)) ?? []);
}

const isGood = ({ from, until, hasEnded }: TokenKey, now: number, slack = 0): boolean => !hasEnded && now >= from - slack && now < until + slack;

function isForEveryone(key: Bytes, posted: readonly TokenKey[], now: number): boolean {
  const isAloneNow = posted.filter((one) => isGood(one, now)).length <= 1;
  return isAloneNow && posted.some((one) => sameBytes(one.key, key) && isGood(one, now, CLOCKS_APART_SECS));
}

export class TokenKeys {
  readonly #services: readonly Service[];
  readonly #program: string;

  constructor(services: readonly Service[], program: string) {
    this.#services = differentServices(services);
    this.#program = program;
  }

  async confirm(key: Bytes, now: number): Promise<void> {
    const lists = whatCameBack(await Promise.allSettled(this.#services.map((service) => listTokenKeys(service, this.#program))));
    if (lists.length < 2) throw new PrivateQuestionError("too-few-services");
    if (!isForEveryone(key, shownByTwo(lists), now)) throw new PrivateQuestionError("another-token-key");
  }
}
