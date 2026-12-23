import { BN, Program } from "@coral-xyz/anchor";
import { ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { expect } from "chai";
import { NeuronCheck, checkProgram } from "../../packages/sdk/src/accounts";
import { withCheck } from "../../packages/sdk/src/check";
import { FakeRpc, Reply, accountReply, fakeRpc, noAccount } from "./sdk_rpc_fake";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const CHECK = "7ih4Mk7A2waGDDDCLMhBRVW3qv4pBqMybYzYiTfoXzsN";
const BEGIN = "23961f2a628d746c";
const BEGIN_CONFIRMED = "50d28d744cdcb322";
const END = "b4a0f9d9c2794610";

const wallet = k(1);
const pay = SystemProgram.transfer({ fromPubkey: wallet, toPubkey: k(2), lamports: 10 });
const price = (microLamports: number) => ComputeBudgetProgram.setComputeUnitPrice({ microLamports });
const units = (n: number) => ComputeBudgetProgram.setComputeUnitLimit({ units: n });
const names = (ixs: TransactionInstruction[]) => ixs.map((i) => i.data.toString("hex"));

describe("wrapping a transaction in the check (unit)", () => {
  let rpc: FakeRpc;
  let program: Program<NeuronCheck>;
  let reply: Reply;

  before(async () => {
    rpc = await fakeRpc(() => reply);
    program = checkProgram(rpc.provider);
  });
  after(() => rpc.close());
  beforeEach(() => {
    reply = noAccount;
    rpc.calls.length = 0;
  });

  const rules = async (over: { solSpent?: number; periodSeconds?: string }) =>
    accountReply(
      await program.coder.accounts.encode("walletRules", {
        wallet,
        authority: wallet,
        periodSeconds: new BN(over.periodSeconds ?? "1000000000000"),
        periodStart: new BN(0),
        solLimit: new BN(1_000),
        solSpent: new BN(over.solSpent ?? 0),
        tokens: [],
        contacts: [],
        open: false,
        lamportsBefore: new BN(0),
        watched: [],
        passed: new BN(0),
        bump: 255,
      }),
      CHECK
    );
  const refusal = (promise: Promise<unknown>) => promise.then(() => "wrapped", (e) => e.message as string);

  it("puts begin first and end last, leaving compute settings in front", async () => {
    const wrapped = await withCheck(program, wallet, [ComputeBudgetProgram.requestHeapFrame({ bytes: 32_768 }), pay], {
      record: false,
    });

    expect(names(wrapped)).to.deep.equal(["0100800000", BEGIN, "020000000a00000000000000", END]);
  });

  it("raises the transaction's own compute limit by what the check needs", async () => {
    const [head] = await withCheck(program, wallet, [units(10_000), pay], { record: false });

    expect(head.data.toString("hex")).to.equal("02" + "80bb0000");
  });

  it("never raises the limit past what a transaction can have", async () => {
    const [head] = await withCheck(program, wallet, [units(1_390_000), pay], { record: false });

    expect(head.data.toString("hex")).to.equal("02" + "c05c1500");
  });

  it("looks the record up when it isn't told, and sizes the limit for the judge if there is one", async () => {
    reply = accountReply(Buffer.alloc(8), CHECK);

    const [head] = await withCheck(program, wallet, [units(10_000), pay]);

    expect(head.data.toString("hex")).to.equal("02" + "98b10100");
  });

  it("wraps nothing when it can't find out whether there is a record", async () => {
    reply = { error: { code: -32005, message: "node is behind" } };

    expect(await refusal(withCheck(program, wallet, [pay]))).to.include("node is behind");
  });

  it("uses the confirming first step only when the owner confirmed", async () => {
    const wrapped = await withCheck(program, wallet, [pay], { record: true, confirmed: true });

    expect(names(wrapped)[0]).to.equal(BEGIN_CONFIRMED);
  });

  it("has the rules' second key sign both steps of a confirmed transaction", async () => {
    const wrapped = await withCheck(program, wallet, [pay], { record: true, confirmed: true, authority: k(7) });

    const signers = [wrapped[0], wrapped[2]].map((i) => i.keys.filter((a) => a.isSigner).map((a) => a.pubkey.toBase58()));

    expect(signers).to.deep.equal([[wallet.toBase58(), k(7).toBase58()], [k(7).toBase58()]]);
  });

  it("refuses to confirm for a wallet that has no judge", async () => {
    const message = await refusal(withCheck(program, wallet, [pay], { record: false, confirmed: true }));

    expect(message).to.equal("only a wallet with a record has a judge to confirm past");
  });

  it("allows a fee of exactly what the rules still let leave", async () => {
    reply = await rules({ solSpent: 500 });

    const wrapped = await withCheck(program, wallet, [units(162_000), price(2_500), pay], { record: false });

    expect(wrapped).to.have.length(5);
  });

  it("asks nothing of the chain when the transaction has no priority fee", async () => {
    const wrapped = await withCheck(program, wallet, [pay], { record: false });

    expect(wrapped).to.have.length(3);
    expect(rpc.calls).to.deep.equal([]);
  });

  it("refuses a fee one lamport past what the rules still let leave", async () => {
    reply = await rules({ solSpent: 501 });

    const message = await refusal(withCheck(program, wallet, [units(162_000), price(2_500), pay], { record: false }));

    expect(message).to.include("priority fee could be 500 lamports, more than the 499 this wallet's rules");
  });

  it("counts nothing as spent once the period is over", async () => {
    reply = await rules({ solSpent: 1_000, periodSeconds: "60" });

    const message = await refusal(withCheck(program, wallet, [units(162_000), price(10_000), pay], { record: false }));

    expect(message).to.include("priority fee could be 2000 lamports, more than the 1000 this wallet's rules");
  });

  it("leaves nothing for a fee when more than the limit was already spent", async () => {
    reply = await rules({ solSpent: 2_000 });

    const message = await refusal(withCheck(program, wallet, [units(162_000), price(2_500), pay], { record: false }));

    expect(message).to.include("more than the 0 this wallet's rules still let leave");
  });
});
