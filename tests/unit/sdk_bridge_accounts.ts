import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { bridgeProgram, settlementProgram } from "../../packages/sdk/src/accounts";

export const k = (n: number) => new PublicKey(Buffer.alloc(32, n));

export interface Checkpoint {
  slot: number;
  root: string;
}

const ZEROS = Array(32).fill(0);

export const withdrawalAccount = (bridge: ReturnType<typeof bridgeProgram>) =>
  bridge.coder.accounts.encode("withdrawal", {
    index: new BN(1),
    sender: k(1),
    recipient: k(2),
    mint: k(3),
    amount: new BN(5_000_000),
    slot: new BN(100),
    bump: 255,
  });

const recorded = (checkpoint?: Checkpoint) => ({
  slot: new BN(checkpoint?.slot ?? 0),
  blockhash: ZEROS,
  stateRoot: [...Buffer.from(checkpoint?.root ?? "00".repeat(32), "hex")],
  postedAt: new BN(checkpoint ? 1_000 : 0),
  invalidated: false,
});

export const settlementAccount = (settle: ReturnType<typeof settlementProgram>, checkpoints: Checkpoint[]) =>
  settle.coder.accounts.encode("rollupState", {
    admin: k(1),
    sequencer: k(1),
    chainId: new BN(7),
    genesisBlockhash: ZEROS,
    latestSlot: new BN(120),
    latestBlockhash: ZEROS,
    latestStateRoot: ZEROS,
    checkpointCount: new BN(checkpoints.length),
    chain: ZEROS,
    lastPostedAt: new BN(1_000),
    paused: false,
    recent: Array.from({ length: 8 }, (_, i) => recorded(checkpoints[i])),
    bump: 255,
    challengePeriod: new BN(60),
    pendingAdmin: PublicKey.default,
  });
