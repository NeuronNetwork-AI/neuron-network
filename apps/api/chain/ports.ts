import type { Connection, PublicKey } from "@solana/web3.js";
import type { LaneSession } from "../../../packages/lane-client/lane.ts";
import type * as modelClient from "../../../packages/model-client/index.ts";

export type Client = Pick<typeof modelClient, "startLocalNode"> & {
  Llm: new (...given: ConstructorParameters<typeof modelClient.Llm>) => Llm;
  ChatModel: Pick<typeof modelClient.ChatModel, "at">;
  pq: Pick<typeof modelClient.pq, "PqKey" | "load" | "isActive"> & { readRecord(connection: Connection, owner: PublicKey): Promise<Pick<modelClient.pq.PqRecord, "keyHash" | "required"> | null> };
};
export type Node = modelClient.LocalNode;
export type Llm = Pick<modelClient.Llm, "connection" | "payer" | "stepPayer" | "info" | "maxTxBytes" | "pollMs" | "pq" | "requirePq"> & {
  fundStepPayer(): Promise<unknown>;
  sendAll(...given: Parameters<modelClient.Llm["sendAll"]>): Promise<unknown>;
};
type Session = modelClient.StorySession | LaneSession;
export type SessionKind = {
  readonly onLane?: boolean;
  create(llm: modelClient.Llm, model: modelClient.ChatModel, first: modelClient.StoryTurn): Promise<Session & { lastTx: string }>;
  attach(llm: modelClient.Llm, model: modelClient.ChatModel, address: PublicKey): Promise<Session>;
};
export type Log = (line: string) => void;
