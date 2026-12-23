import { PublicKey } from "@solana/web3.js";
import { Chats, ChatRooms, chainBackend, LIMITS } from "./chats.ts";
import type { Chain, Encoder, Log, Llm, ModelAt, ModelInfo, Passes, Room, SessionKind } from "./chats.ts";
import { readerSessionsFile } from "./models.ts";
import type { ListedModel } from "./models.ts";

const RETRY_MS = 5 * 60_000;
const LIVE_EVERY_MS = 10_000;
const SWEEP_EVERY_MS = 60_000;
const SAMPLE_LINE = "Hello, world. 123";

type Tokenizer = Encoder & { close: () => void };

export type RoomsOptions = {
  list: ListedModel[];
  chain: () => Chain;
  llm: () => Llm;
  Session: SessionKind;
  modelAt: ModelAt;
  chatInfo: (model: string, options: { maxSeq: number }) => ModelInfo;
  chatInfoLater: (model: string, options: { maxSeq: number; blob: string }) => Promise<ModelInfo>;
  encoderOf: (model: string) => Tokenizer;
  encoders: Map<string, Tokenizer>;
  sessionsFile: string | null;
  nodeCopy: (address: string) => string;
  liveAddresses: (() => Promise<ReadonlySet<string>>) | null;
  log: Log;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function openRooms({ list, chain, llm, Session, modelAt, chatInfo, chatInfoLater, encoderOf, encoders, sessionsFile, nodeCopy, liveAddresses, log }: RoomsOptions) {
  const liveIds = new Set<string>();
  const addressOf = (entry: Pick<ListedModel, "address">): PublicKey => (entry.address ? new PublicKey(entry.address) : chain().model.address);
  const open = async ({ entry, index, room, info, enc }: { entry: ListedModel; index: number; room: Room; info: ModelInfo; enc: Encoder }): Promise<void> => {
    const backend = chainBackend({ chain, llm, info, enc, file: readerSessionsFile(sessionsFile, entry.id, index), Session, modelAt, name: entry.name, address: () => addressOf(entry), ...(entry.system ? { system: entry.system } : {}) });
    await backend.init();
    room.chats = new Chats(backend, { log });
  };

  const rooms: Room[] = [];
  for (const [index, entry] of list.entries()) {
    const room: Room = { id: entry.id, name: entry.name, line: entry.line, holders: entry.holders === true, chats: null };
    rooms.push(room);
    if (entry.address) continue;
    const enc = encoders.get(entry.model) ?? encoderOf(entry.model);
    encoders.set(entry.model, enc);
    await open({ entry, index, room, info: chatInfo(entry.model, { maxSeq: LIMITS.maxSeq }), enc });
  }

  const triedAt = new Map<string, number>();
  const opening = new Set<string>();
  const openAdded = async (entry: ListedModel & { address: string }, index: number, room: Room): Promise<void> => {
    const info = await chatInfoLater(entry.model, { maxSeq: LIMITS.maxSeq, blob: nodeCopy(entry.address) });
    const enc = encoders.get(entry.model) ?? encoderOf(entry.model);
    const pieces = (await enc.encode(SAMPLE_LINE)).map((token) => Buffer.from(info.vocab[token] ?? []));
    if (Buffer.concat(pieces).toString() !== SAMPLE_LINE) {
      if (!encoders.has(entry.model)) enc.close();
      throw new Error(`the tokenizer named ${entry.model} isn't the one of the model at ${entry.address}`);
    }
    encoders.set(entry.model, enc);
    await open({ entry, index, room, info, enc });
    log(`${entry.id} (${entry.address}) is open on readers' terminals`);
  };
  const openLive = (): void => {
    for (const [index, entry] of list.entries()) {
      const { id, address } = entry;
      const room = rooms[index];
      if (!room || !address || room.chats || opening.has(id) || !liveIds.has(id)) continue;
      if (Date.now() - (triedAt.get(id) ?? -Infinity) < RETRY_MS) continue;
      triedAt.set(id, Date.now());
      opening.add(id);
      openAdded({ ...entry, address }, index, room)
        .catch((error: unknown) => {
          triedAt.set(id, Date.now());
          log(`${id} can't be opened on readers' terminals yet: ${messageOf(error)}`);
        })
        .finally(() => opening.delete(id));
    }
  };
  const refreshLive = async (): Promise<void> => {
    try {
      const addresses = liveAddresses ? await liveAddresses() : null;
      liveIds.clear();
      for (const entry of list) if (!addresses || addresses.has(addressOf(entry).toBase58())) liveIds.add(entry.id);
      if (liveAddresses) openLive();
    } catch (error) {
      log(`couldn't ask which models are live: ${messageOf(error)}`);
    }
  };
  if (!liveAddresses) for (const entry of list) if (entry.address) log(`${entry.id} has an address, which only a model added to the model lane has: it isn't offered on this chain`);

  const start = async ({ passes, gated }: { passes: Passes | null; gated: (room: Room) => boolean }): Promise<ChatRooms> => {
    await refreshLive();
    setInterval(refreshLive, LIVE_EVERY_MS).unref();
    const chats = new ChatRooms(rooms, { live: () => liveIds, passes, gated });
    setInterval(() => chats.sweep(), SWEEP_EVERY_MS).unref();
    const keptAt = sessionsFile ? `; their addresses kept beside ${sessionsFile}` : "";
    log(`readers' terminals are open with ${rooms.length} model${rooms.length === 1 ? "" : "s"} (${list.map(({ id }) => id).join(", ")}): ${LIMITS.slots} sessions each of ${LIMITS.maxSeq} positions, ${LIMITS.running} replies at a time${keptAt}`);
    return chats;
  };

  return { addressOf, start };
}
