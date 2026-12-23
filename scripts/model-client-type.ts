import type { Connection, Keypair, PublicKey } from "@solana/web3.js";

type ModelFile = { blob: string; sha256: string };
type Uploading = {
  uploadModel: (blob: Buffer) => Promise<{ model: PublicKey; hash: string }>;
};

export type ModelClient = {
  CLI: string;
  readKeypair: (file: string) => Keypair;
  loadInfo: (maxSeq: number, model: string) => ModelFile;
  Llm: new (
    connection: Connection,
    payer: Keypair,
    program: PublicKey,
    info: ModelFile,
    options: { concurrency: number }
  ) => Uploading;
};
