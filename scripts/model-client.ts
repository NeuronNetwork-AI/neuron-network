import type { Connection, Keypair, PublicKey } from "@solana/web3.js";
import * as path from "path";
import { pathToFileURL } from "url";

type ModelFile = { blob: string; sha256: string };
type ModelClient = {
  CLI: string;
  readKeypair(file: string): Keypair;
  loadInfo(maxSeq: number, model: string): ModelFile;
  Llm: new (
    connection: Connection,
    payer: Keypair,
    program: PublicKey,
    info: ModelFile,
    options: { concurrency: number }
  ) => {
    uploadModel(blob: Buffer): Promise<{ model: PublicKey; hash: string }>;
  };
};

const esmImport = new Function("url", "return import(url)") as (
  url: string
) => Promise<ModelClient>;
const FILE = path.join(__dirname, "../packages/model-client/index.ts");

export const loadModelClient = (): Promise<ModelClient> =>
  esmImport(pathToFileURL(FILE).href);
