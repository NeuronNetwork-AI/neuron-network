import { AnchorProvider } from "@coral-xyz/anchor";
import { Connection, Keypair } from "@solana/web3.js";
import { Server, createServer } from "http";
import type { AddressInfo } from "net";
import { text } from "stream/consumers";

export interface Call {
  method: string;
  params: any[];
}
export type Reply = { result: unknown } | { error: { code: number; message: string } };

export interface FakeRpc {
  url: string;
  provider: AnchorProvider;
  calls: Call[];
  close: () => Promise<void>;
}

export const accountReply = (data: Buffer, owner: string): Reply => ({
  result: {
    context: { slot: 1 },
    value: { data: [data.toString("base64"), "base64"], executable: false, lamports: 1_500_000, owner, rentEpoch: 0 },
  },
});
export const noAccount: Reply = { result: { context: { slot: 1 }, value: null } };

function providerAt(url: string): AnchorProvider {
  const { publicKey } = Keypair.generate();
  const wallet = { publicKey, signTransaction: async (t: any) => t, signAllTransactions: async (t: any) => t };
  return new AnchorProvider(new Connection(url), wallet, {});
}

function closing(server: Server): Promise<void> {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(() => resolve()));
}

export async function fakeRpc(answer: (call: Call) => Reply): Promise<FakeRpc> {
  const calls: Call[] = [];
  const server = createServer(async (req, res) => {
    const { id, method, params } = JSON.parse(await text(req));
    calls.push({ method, params });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...answer({ method, params }) }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, provider: providerAt(url), calls, close: () => closing(server) };
}
