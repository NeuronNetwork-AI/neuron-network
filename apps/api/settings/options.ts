export type Env = Readonly<Record<string, string | undefined>>;
type Given = string | true | undefined;

const MARK = "--";

export class Options {
  readonly #words: readonly string[];
  readonly #env: Env;

  constructor(words: readonly string[], env: Env) {
    this.#words = words;
    this.#env = env;
  }

  option(name: string): Given {
    const at = this.#words.indexOf(`${MARK}${name}`);
    if (at < 0) return undefined;
    const value = this.#words[at + 1];
    return value === undefined || value.startsWith(MARK) ? true : value;
  }

  variable(name: string): string | undefined {
    return this.#env[name] || undefined;
  }

  either(option: string, variable: string): Given {
    return this.option(option) ?? this.variable(variable);
  }

  isOn(option: string, variable: string): boolean {
    return this.option(option) !== undefined || this.#env[variable] === "1";
  }

  named(prefixes: RegExp): Env {
    return Object.fromEntries(Object.entries(this.#env).filter(([name]) => prefixes.test(name)));
  }
}

export function wholeNumber(options: Options, name: string, { fallback, least }: { fallback: number; least: number }): number {
  const text = options.variable(name);
  const value = Number(text ?? fallback);
  if (!Number.isInteger(value) || value < least || value >= 2 ** 64) throw new Error(`${name} is a whole number of ${least} or more, not ${text}`);
  return value;
}
