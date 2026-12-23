import { PublicKey } from "@solana/web3.js";
import { chainSessions } from "./chain-sessions.ts";
import type { ChainParts, Encoder, Llm, ModelInfo } from "./chain-sessions.ts";
import { ChatRooms } from "./chat-rooms.ts";
import type { Gated, Passes, Room } from "./chat-rooms.ts";
import { Chats } from "./chats.ts";
import { readerSessionsFile } from "./kept-sessions.ts";
import { LIMITS, messageOf } from "./limits.ts";
import type { Log } from "./limits.ts";
import type { ListedModel } from "./model-list.ts";

const RETRY_MS = 5 * 60_000;
const LIVE_EVERY_MS = 10_000;
const SWEEP_EVERY_MS = 60_000;
const SAMPLE_LINE = "Hello, world. 123";

type Tokenizer = Encoder & { close: () => void };
type Entry = { listed: ListedModel; index: number; room: Room };
type AddedEntry = Entry & { address: string };

type OpeningOptions = ChainParts & {
  llm: () => Llm;
  list: ListedModel[];
  chatInfo: (model: string, options: { maxSeq: number }) => ModelInfo;
  chatInfoLater: (model: string, options: { maxSeq: number; blob: string }) => Promise<ModelInfo>;
  encoderOf: (model: string) => Tokenizer;
  encoders: Map<string, Tokenizer>;
  sessionsFile: string | null;
  nodeCopy: (address: string) => string;
  liveAddresses: (() => Promise<ReadonlySet<string>>) | null;
  log: Log;
};

class Opening {
  readonly #options: OpeningOptions;
  readonly #entries: Entry[];
  readonly #liveIds = new Set<string>();
  readonly #triedAt = new Map<string, number>();
  readonly #underWay = new Set<string>();
  #asked = 0;
  #answered = 0;

  constructor(options: OpeningOptions) {
    this.#options = options;
    this.#entries = options.list.map((listed, index) => ({ listed, index, room: { id: listed.id, name: listed.name, line: listed.line, holders: listed.holders === true, chats: null } }));
  }

  addressOf({ address }: Pick<ListedModel, "address">): PublicKey {
    return address ? new PublicKey(address) : this.#options.chain().model.address;
  }

  async openOwn(): Promise<void> {
    const { chatInfo, encoders, liveAddresses, log } = this.#options;
    for (const entry of this.#entries) {
      const { model, address } = entry.listed;
      if (address) continue;
      const enc = this.#encoderFor(model);
      encoders.set(model, enc);
      await this.#open(entry, chatInfo(model, { maxSeq: LIMITS.maxSeq }), enc);
    }
    if (liveAddresses) return;
    for (const { listed } of this.#entries) if (listed.address) log(`${listed.id} has an address, which only a model added to the model lane has: it isn't offered on this chain`);
  }

  #encoderFor(model: string): Tokenizer {
    return this.#options.encoders.get(model) ?? this.#options.encoderOf(model);
  }

  async #open({ listed, index, room }: Entry, info: ModelInfo, enc: Encoder): Promise<void> {
    const { chain, llm, Session, modelAt, sessionsFile, log } = this.#options;
    const { id, name, system } = listed;
    const backend = await chainSessions({ chain, llm, Session, modelAt, info, enc, log, name, file: readerSessionsFile(sessionsFile, id, index), address: () => this.addressOf(listed), ...(system ? { system } : {}) });
    room.chats = new Chats(backend, { log });
  }

  async #openAdded(entry: AddedEntry): Promise<void> {
    const { chatInfoLater, encoders, nodeCopy, log } = this.#options;
    const { listed: { id, model }, address } = entry;
    const info = await chatInfoLater(model, { maxSeq: LIMITS.maxSeq, blob: nodeCopy(address) });
    const enc = this.#encoderFor(model);
    const pieces = (await enc.encode(SAMPLE_LINE)).map((token) => Buffer.from(info.vocab[token] ?? []));
    if (Buffer.concat(pieces).toString() !== SAMPLE_LINE) {
      if (!encoders.has(model)) enc.close();
      throw new Error(`the tokenizer named ${model} isn't the one of the model at ${address}`);
    }
    encoders.set(model, enc);
    await this.#open(entry, info, enc);
    log(`${id} (${address}) is open on readers' terminals`);
  }

  #isDue({ listed: { id }, room }: Entry): boolean {
    return !room.chats && !this.#underWay.has(id) && this.#liveIds.has(id) && Date.now() - (this.#triedAt.get(id) ?? -Infinity) >= RETRY_MS;
  }

  #openLive(): void {
    for (const entry of this.#entries) {
      const { id, address } = entry.listed;
      if (!address || !this.#isDue(entry)) continue;
      this.#underWay.add(id);
      this.#openAdded({ ...entry, address })
        .catch((error: unknown) => {
          this.#triedAt.set(id, Date.now());
          this.#options.log(`${id} can't be opened on readers' terminals yet: ${messageOf(error)}`);
        })
        .finally(() => this.#underWay.delete(id));
    }
  }

  async #refreshLive(): Promise<void> {
    const { liveAddresses, log } = this.#options;
    this.#asked += 1;
    const asked = this.#asked;
    try {
      const addresses = liveAddresses ? await liveAddresses() : null;
      if (asked < this.#answered) return;
      this.#answered = asked;
      this.#liveIds.clear();
      for (const { listed } of this.#entries) if (!addresses || addresses.has(this.addressOf(listed).toBase58())) this.#liveIds.add(listed.id);
      if (liveAddresses) this.#openLive();
    } catch (error) {
      log(`couldn't ask which models are live: ${messageOf(error)}`);
    }
  }

  async start({ passes, gated }: { passes: Passes | null; gated: Gated }): Promise<ChatRooms> {
    await this.#refreshLive();
    setInterval(() => this.#refreshLive(), LIVE_EVERY_MS).unref();
    const chats = new ChatRooms(this.#entries.map(({ room }) => room), { live: () => this.#liveIds, passes, gated });
    setInterval(() => chats.sweep(), SWEEP_EVERY_MS).unref();
    this.#options.log(this.#openLine());
    return chats;
  }

  #openLine(): string {
    const { list, sessionsFile } = this.#options;
    const keptAt = sessionsFile ? `; their addresses kept beside ${sessionsFile}` : "";
    return `readers' terminals are open with ${list.length} model${list.length === 1 ? "" : "s"} (${list.map(({ id }) => id).join(", ")}): ${LIMITS.slots} sessions each of ${LIMITS.maxSeq} positions, ${LIMITS.running} replies at a time${keptAt}`;
  }
}

export async function openRooms(options: OpeningOptions): Promise<Pick<Opening, "addressOf" | "start">> {
  const opening = new Opening(options);
  await opening.openOwn();
  return { addressOf: (entry) => opening.addressOf(entry), start: (gate) => opening.start(gate) };
}
