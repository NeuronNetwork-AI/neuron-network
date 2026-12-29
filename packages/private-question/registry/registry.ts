import type { Bytes } from "../bytes.ts";
import { toBase64 } from "../bytes.ts";
import { digestOf } from "../cipher.ts";
import { PrivateQuestionError } from "../errors.ts";
import { agreedBy, isNearlyAll } from "./agreement.ts";
import type { Entry } from "./entry.ts";
import { coveredByDigest, readEntry } from "./entry.ts";
import type { Listing, Service } from "./service.ts";
import { listEntries, readAccounts } from "./service.ts";

const MOST_IN_ONE_CALL = 100;

type Accounts = Map<string, Bytes>;

const chunksOf = <Item>(items: readonly Item[], size: number): Item[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, (at + 1) * size));

const whatCameBack = <Value>(settled: readonly PromiseSettledResult<Value>[]): Value[] => settled.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));

export class Registry {
  readonly #services: readonly Service[];
  readonly #program: string;
  #byDigest: Accounts = new Map();

  constructor(services: readonly Service[], program: string) {
    if (new Set(services.map(({ name }) => name)).size < 2) throw new PrivateQuestionError("too-few-services");
    this.#services = services;
    this.#program = program;
  }

  async read(): Promise<Entry[]> {
    const listings = await Promise.allSettled(this.#services.map((service) => listEntries(service, this.#program)));
    const listing = agreedBy(whatCameBack(listings));
    const digests = new Set(listing.values());
    const accounts: Accounts = new Map([...this.#byDigest].filter(([digest]) => digests.has(digest)));
    for (const service of this.#services) await this.#addMissing(accounts, listing, service);
    if (!isNearlyAll(accounts.size, digests.size)) throw new PrivateQuestionError("services-disagree");
    this.#byDigest = accounts;
    return [...accounts.values()].flatMap((account) => readEntry(account) ?? []);
  }

  async #addMissing(accounts: Accounts, listing: Listing, service: Service): Promise<void> {
    const missing = [...listing].filter(([, digest]) => !accounts.has(digest));
    const wanted = new Set(missing.map(([, digest]) => digest));
    const calls = chunksOf(missing, MOST_IN_ONE_CALL).map((chunk) => readAccounts(service, chunk.map(([address]) => address)));
    const found = whatCameBack(await Promise.allSettled(calls)).flat();
    for (const account of found.filter((one) => one !== null)) {
      const digest = toBase64(await digestOf(coveredByDigest(account)));
      if (wanted.has(digest)) accounts.set(digest, account);
    }
  }
}
