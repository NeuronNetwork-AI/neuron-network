import { ComputeBudgetProgram, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { expect } from "chai";
import { checkComputeUnits, checkedAccounts, priorityFee } from "../../packages/sdk/src/check";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const price = (microLamports: number) => ComputeBudgetProgram.setComputeUnitPrice({ microLamports });
const units = (n: number) => ComputeBudgetProgram.setComputeUnitLimit({ units: n });
const raw = (bytes: number[]) =>
  new TransactionInstruction({ programId: ComputeBudgetProgram.programId, keys: [], data: Buffer.from(bytes) });
const touching = (...keys: [number, boolean][]) =>
  new TransactionInstruction({
    programId: k(99),
    keys: keys.map(([n, isWritable]) => ({ pubkey: k(n), isSigner: true, isWritable })),
    data: Buffer.alloc(0),
  });

describe("the most a transaction's priority fee can be (unit)", () => {
  it("is nothing when no price is set", () => {
    expect(priorityFee([units(1_400_000)])).to.equal(0n);
  });

  it("rounds a fraction of a lamport up to one", () => {
    expect(priorityFee([units(1), price(1)])).to.equal(1n);
  });

  it("adds nothing to an exact number of lamports", () => {
    expect(priorityFee([units(1_000_000), price(3)])).to.equal(3n);
  });

  it("never counts more units than a transaction can have", () => {
    expect(priorityFee([units(4_000_000_000), price(1_000_000)])).to.equal(1_400_000n);
  });

  it("caps the default for many instructions at the same maximum", () => {
    const instructions = [price(1_000_000), ...Array(20).fill(touching())];

    expect(priorityFee(instructions)).to.equal(1_400_000n);
  });

  it("takes the highest price when the transaction names two", () => {
    expect(priorityFee([units(1_000_000), price(9), price(2)])).to.equal(9n);
  });

  it("ignores price and limit instructions cut short", () => {
    const cut = [price(2_000_000), raw([3, 255, 255]), raw([2, 1])];

    expect(priorityFee(cut)).to.equal(1_200_000n);
  });

  it("ignores another program's instruction that looks like a price", () => {
    const lookalike = new TransactionInstruction({ programId: k(99), keys: [], data: price(5).data });

    expect(priorityFee([lookalike])).to.equal(0n);
  });
});

describe("what the check is shown (unit)", () => {
  it("lists each account that can change once, in first-seen order", () => {
    const shown = checkedAccounts(k(1), k(2), [touching([5, true], [3, true]), touching([5, true], [4, true])]);

    expect(shown.map((a) => a.pubkey.toBase58())).to.deep.equal([k(5), k(3), k(4)].map((p) => p.toBase58()));
  });

  it("leaves out the wallet, its rules and accounts that are only read", () => {
    const shown = checkedAccounts(k(1), k(2), [touching([1, true], [2, true], [3, false], [4, true])]);

    expect(shown.map((a) => a.pubkey.toBase58())).to.deep.equal([k(4).toBase58()]);
  });

  it("shows an account one instruction reads and a later one writes", () => {
    const shown = checkedAccounts(k(1), k(2), [touching([3, false]), touching([3, true])]);

    expect(shown.map((a) => a.pubkey.toBase58())).to.deep.equal([k(3).toBase58()]);
  });

  it("asks for them read-only and unsigned", () => {
    const [shown] = checkedAccounts(k(1), k(2), [touching([3, true])]);

    expect([shown.isSigner, shown.isWritable]).to.deep.equal([false, false]);
  });
});

describe("compute added for the check (unit)", () => {
  it("is 30,000 units and 8,000 for each account shown", () => {
    expect(checkComputeUnits(3)).to.equal(54_000);
  });

  it("adds 60,000 and 3,000 an account more for a wallet with a record", () => {
    expect(checkComputeUnits(3, true)).to.equal(123_000);
  });
});
