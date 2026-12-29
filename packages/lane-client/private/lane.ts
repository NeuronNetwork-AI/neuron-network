import { Forwarders, PrivateConversation, Purse, straightTo } from "../../private-question/ask/index.ts";
import { approvedFor, Registry, serviceAt, TokenKeys } from "../../private-question/registry/index.ts";
import type { Entry, Rules } from "../../private-question/registry/index.ts";
import { LaneError } from "../errors.ts";
import { PrivateLaneConversation } from "./conversation.ts";
import { explaining, explainPrivate } from "./errors.ts";

const SECOND_MS = 1000;
const LEAST_FORWARDERS = 2;
const SAMPLING = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 };
const LONGEST_ANSWER = 128;

export type PrivateLaneOptions = { readonly site: string; readonly forwarders: readonly string[]; readonly solana: readonly string[]; readonly program: string; readonly rules: Rules };
export type PrivateConversationOptions = { readonly system?: string; readonly sampling?: Partial<typeof SAMPLING>; readonly maxNew?: number };

const hostOf = (url: string): string => new URL(url).host;

function checkForwarders(site: string, forwarders: readonly string[]): void {
  const hosts = new Set(forwarders.map(hostOf));
  if (hosts.size < LEAST_FORWARDERS) throw new LaneError("refused", "Private questions need at least two forwarders at different addresses, so that no single one carries them all.");
  if (hosts.has(hostOf(site))) throw new LaneError("refused", "The site can't be its own forwarder: it would see who asks.");
}

const nowSecs = (): number => Math.floor(Date.now() / SECOND_MS);

function listsOn(solana: readonly string[], program: string): { registry: Registry; tokenKeys: TokenKeys } {
  try {
    const services = solana.map(serviceAt);
    return { registry: new Registry(services, program), tokenKeys: new TokenKeys(services, program) };
  } catch (thrown) {
    throw explainPrivate(thrown);
  }
}

export class PrivateLane {
  readonly #registry: Registry;
  readonly #rules: Rules;
  readonly #forwarders: Forwarders;
  readonly #purse: Purse;

  constructor({ site, forwarders, solana, program, rules }: PrivateLaneOptions) {
    checkForwarders(site, forwarders);
    const { registry, tokenKeys } = listsOn(solana, program);
    this.#registry = registry;
    this.#rules = rules;
    this.#forwarders = new Forwarders(site, forwarders);
    this.#purse = new Purse(straightTo(site), (key) => tokenKeys.confirm(key, nowSecs()));
  }

  open(model: string, { system, sampling, maxNew = LONGEST_ANSWER }: PrivateConversationOptions = {}): Promise<PrivateLaneConversation> {
    return explaining(async () => {
      const approved = await this.#approvedFor(model);
      if (approved.length === 0) throw new LaneError("no-such-model", `No approved machine answers private questions with the model ${model}.`);
      const talk = new PrivateConversation({
        wayForOneQuestion: () => this.#forwarders.forOneQuestion(),
        purse: this.#purse,
        approvedNow: () => this.#approvedFor(model),
        model,
        sampling: { ...SAMPLING, ...sampling },
        longestAnswer: maxNew,
        ...(system === undefined ? {} : { system }),
      });
      return new PrivateLaneConversation(talk);
    });
  }

  async #approvedFor(model: string): Promise<Entry[]> {
    return approvedFor(model, await this.#registry.read(), this.#rules, nowSecs());
  }
}
