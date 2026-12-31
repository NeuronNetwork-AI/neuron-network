import fs from "node:fs";
import { isObject, type Log, messageOf } from "./outside.ts";

const KINDS = ["models", "tools"] as const;

export type Kind = (typeof KINDS)[number];
export type Mode = "free" | "gated";

const keyOf = (kind: Kind, id: string): string => `${kind}/${id}`;

function modesIn(text: string): Map<string, Mode> {
  const doc: unknown = JSON.parse(text);
  if (!isObject(doc)) throw new Error("the access file is an object with `models` and `tools`");
  const modes = new Map<string, Mode>();
  for (const kind of KINDS) {
    const section = doc[kind] === undefined ? {} : doc[kind];
    if (!isObject(section)) throw new Error(`the access file's \`${kind}\` is an object of ids`);
    for (const [id, mode] of Object.entries(section)) {
      if (mode !== "free" && mode !== "gated") throw new Error(`the access file says "${mode}" for ${keyOf(kind, id)}: it is free or gated`);
      modes.set(keyOf(kind, id), mode);
    }
  }
  return modes;
}

function changedAt(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

export class Access {
  #file: string | null;
  #log: Log;
  #modes = new Map<string, Mode>();
  #readAt: number | null = null;

  constructor(file: string | null = null, { log = () => {} }: { log?: Log } = {}) {
    this.#file = file;
    this.#log = log;
    if (!file) return;
    this.#readAt = fs.statSync(file).mtimeMs;
    this.#modes = modesIn(fs.readFileSync(file, "utf8"));
  }

  #reload(file: string): void {
    const at = changedAt(file);
    if (at === null || at === this.#readAt) return;
    this.#readAt = at;
    try {
      this.#modes = modesIn(fs.readFileSync(file, "utf8"));
    } catch (e) {
      this.#log(`gate: ${file} wasn't taken (${messageOf(e)}); the last good one stands`);
    }
  }

  of(kind: Kind, id: string, fallback: Mode): Mode {
    if (this.#file) this.#reload(this.#file);
    return this.#modes.get(keyOf(kind, id)) ?? fallback;
  }
}
