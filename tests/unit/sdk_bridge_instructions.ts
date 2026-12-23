import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { bridgeProgram } from "../../packages/sdk/src/accounts";
import { depositInstructions, rollupWithdrawInstruction } from "../../packages/sdk/src/bridge";
import { FakeRpc, accountReply, fakeRpc, noAccount } from "./sdk_rpc_fake";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const BRIDGE = "3a9bnLetTB5TRzRmLW3c6tcKQ6Qcb9cU73BhaS4Qc4ji";
const WRAPPED_SOL = new PublicKey("So11111111111111111111111111111111111111112");

describe("building bridge deposits and withdrawals (unit)", () => {
  let rpc: FakeRpc;
  let account: Buffer | null;

  before(async () => {
    rpc = await fakeRpc(() => (account ? accountReply(account, BRIDGE) : noAccount));
  });
  after(() => rpc.close());

  const solanaBridge = async (depositCount: number) => {
    const program = bridgeProgram(rpc.provider);
    account = await program.coder.accounts.encode("bridge", {
      admin: k(1),
      pendingAdmin: PublicKey.default,
      chainId: new BN(7),
      rollup: k(2),
      paused: false,
      depositCount: new BN(depositCount),
      depositChain: Array(32).fill(0),
      withdrawalCount: new BN(0),
      bump: 255,
    });
    return program;
  };
  const deposit = { chainId: 7, amount: 5_000_000, depositor: k(5), recipient: k(6) };

  it("numbers a deposit with the bridge's current count", async () => {
    const program = await solanaBridge(4);

    const built = await depositInstructions(program, { ...deposit, mint: k(3) });

    expect(built.index).to.equal(4n);
    expect(built.deposit.toBase58()).to.equal("7dS8zqiYtcz6TvoxoRibNCzcYkjbHRWJmSMKMx5LJz69");
  });

  it("sends a token deposit as one instruction carrying the amount and the rollup recipient", async () => {
    const program = await solanaBridge(0);

    const { instructions } = await depositInstructions(program, { ...deposit, mint: k(3) });

    expect(instructions.map((i) => i.data.toString("hex"))).to.deep.equal([
      "f223c68952e1f2b6" + "404b4c0000000000" + "06".repeat(32),
    ]);
  });

  it("wraps SOL into the depositor's account before depositing it", async () => {
    const program = await solanaBridge(0);

    const { instructions } = await depositInstructions(program, { ...deposit, mint: WRAPPED_SOL });

    expect(instructions).to.have.length(4);
    expect(instructions[1].data.toString("hex")).to.equal("02000000" + "404b4c0000000000");
  });

  it("wraps nothing when the depositor names a wrapped SOL account of their own", async () => {
    const program = await solanaBridge(0);

    const { instructions } = await depositInstructions(program, { ...deposit, mint: WRAPPED_SOL, depositorToken: k(8) });

    expect(instructions.map((i) => i.programId.toBase58())).to.deep.equal([BRIDGE]);
  });

  it("builds nothing for a chain that has no bridge", async () => {
    const program = bridgeProgram(rpc.provider);
    account = null;

    const failure = await depositInstructions(program, { ...deposit, mint: k(3) }).catch((e) => e.message);

    expect(failure).to.include("Account does not exist");
  });

  it("numbers a rollup withdrawal with the rollup's current count", async () => {
    const program = bridgeProgram(rpc.provider);
    account = await program.coder.accounts.encode("rollupBridge", {
      admin: k(1),
      relayer: k(2),
      chainId: new BN(7),
      nextDeposit: new BN(0),
      depositChain: Array(32).fill(0),
      withdrawalCount: new BN(1),
      bump: 255,
    });

    const built = await rollupWithdrawInstruction(program, { chainId: 7, mint: k(3), amount: 9, sender: k(5), recipient: k(6) });

    expect(built.index).to.equal(1n);
    expect(built.withdrawal.toBase58()).to.equal("5dPRb5FkigyFthLNQohRjdHVg7SLs3VtowfJJLkAKow6");
  });
});
