import type { Bytes } from "../bytes.ts";
import { toBase64 } from "../bytes.ts";
import { digestOf } from "../cipher.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { KeyPair } from "./issuing.ts";
import { isGenuine, isIssuedFor, makeKeyPair, signBlinded } from "./issuing.ts";
import { CHALLENGE, readToken, TOKENS_AT_ONCE } from "./token.ts";

const LONGEST_KEY_MS = 86_400_000;
const MOST_FOR_ONE_KEY = 500_000;
const NAME_BYTES = 16;

type Drawer = { readonly id: string; readonly keys: KeyPair; readonly since: number; readonly spent: Set<string>; signed: number };

const nameOf = (token: Bytes): string => String.fromCharCode(...readToken(token).nonce.subarray(0, NAME_BYTES));

export const isKeyWornOut = ({ since, signed }: Pick<Drawer, "since" | "signed">, now: number): boolean => now - since >= LONGEST_KEY_MS || signed >= MOST_FOR_ONE_KEY;

async function newDrawer(since: number): Promise<Drawer> {
  const keys = makeKeyPair();
  return { id: toBase64(await digestOf(keys.publicKey)), keys, since, spent: new Set(), signed: 0 };
}

export class Till {
  #now: Drawer;
  #before: Drawer | null = null;

  private constructor(first: Drawer) {
    this.#now = first;
  }

  static async open(now: number): Promise<Till> {
    return new Till(await newDrawer(now));
  }

  get key(): Bytes {
    return this.#now.keys.publicKey;
  }

  async sign(request: Bytes): Promise<Bytes> {
    const drawer = this.#now;
    if (!(await isIssuedFor(drawer.keys.publicKey, request))) throw new PrivateQuestionError("not-tokens");
    drawer.signed += TOKENS_AT_ONCE;
    return signBlinded(drawer.keys, request);
  }

  async takes(token: Bytes): Promise<boolean> {
    const drawer = this.#drawerOf(token);
    return drawer !== undefined && isGenuine(token, drawer.keys, CHALLENGE);
  }

  isSpent(token: Bytes): boolean {
    return this.#drawerOf(token)?.spent.has(nameOf(token)) ?? true;
  }

  spend(token: Bytes): void {
    this.#drawerOf(token)?.spent.add(nameOf(token));
  }

  async changeKeyIfDue(now: number): Promise<void> {
    if (!isKeyWornOut(this.#now, now)) return;
    const next = await newDrawer(now);
    [this.#before, this.#now] = [this.#now, next];
  }

  #drawerOf(token: Bytes): Drawer | undefined {
    const id = toBase64(readToken(token).keyId);
    return [this.#now, this.#before].find((drawer) => drawer?.id === id) ?? undefined;
  }
}
