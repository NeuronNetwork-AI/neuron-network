import type * as modelClient from "../../../packages/model-client/index.cjs";

export type Client = Pick<typeof modelClient, "startLocalNode" | "Llm" | "ChatModel"> & { pq: Pick<typeof modelClient.pq, "PqKey" | "load" | "isActive" | "readRecord"> };
export type Node = modelClient.LocalNode;
export type Llm = modelClient.Llm;
export type Log = (line: string) => void;
