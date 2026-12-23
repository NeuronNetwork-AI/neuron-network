import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import {
  accountLeaf,
  bridgeAssetPda,
  bridgePda,
  bridgeVaultPda,
  claimPda,
  depositPda,
  encodeWithdrawalAccount,
  finalizeWithdrawalArgs,
  nextDepositChain,
  rollupBridgePda,
  withdrawalHash,
  withdrawalPda,
  wrappedMintPda,
} from "../../packages/sdk/src/bridge";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const record = () => ({ index: 1, sender: k(1), recipient: k(2), mint: k(3), amount: 5_000_000, slot: 100, bump: 255 });
const bridge = new PublicKey("dRjnoBegw9o8DvSJ1SXTuyMfHwAWTVTUdv7w79DYThh");

describe("bridge hashes and record layout (unit)", () => {
  it("folds a deposit's fields into the chain in the documented order", () => {
    const deposit = { index: 3, depositor: k(1), recipient: k(2), mint: k(3), amount: 5_000_000, decimals: 6 };

    const next = nextDepositChain(Buffer.alloc(32, 9), deposit);

    expect(next.toString("hex")).to.equal("d93152ad9bbb60ac590a68bed64551530ffb20d48fe94e5af328e67ee0d5918f");
  });

  it("identifies a withdrawal by everything but its bump", () => {
    const hash = withdrawalHash(7, { ...record(), bump: 1 });

    expect(hash.toString("hex")).to.equal("607cfdb8eef75fbe92630f3359f74e351d256eb22e040099bdd7fff8d5a23212");
  });

  it("writes a withdrawal record as the 129 bytes the program keeps", () => {
    const data = encodeWithdrawalAccount(record());

    expect(data.toString("hex")).to.equal(
      "0a2dd3b681eb5a52" +
        "0100000000000000" +
        "01".repeat(32) +
        "02".repeat(32) +
        "03".repeat(32) +
        "404b4c0000000000" +
        "6400000000000000" +
        "ff"
    );
  });

  it("makes the same account leaf as the program and the rollup for their shared example", () => {
    const leaf = accountLeaf(k(7), 1_234_567, k(9), false, Buffer.from([1, 2, 3, 4, 5]));

    expect(leaf.toString("hex")).to.equal("f6de829df7285cbdc9ed709a874ea4114a15a6a9aa45212b81167f65748c7811");
  });

  it("keeps amounts past what a floating point number holds, given as big numbers", () => {
    const args = finalizeWithdrawalArgs(
      7,
      { ...record(), amount: new BN("18446744073709551615") },
      { slot: 100, stateRoot: Buffer.alloc(32), leafIndex: 0, leafCount: 1, proof: [], lamports: 1 }
    );

    expect(args.amount.toString()).to.equal("18446744073709551615");
  });

  it("refuses to hash a negative amount", () => {
    expect(() => withdrawalHash(7, { ...record(), amount: -1 })).to.throw(RangeError);
  });
});

describe("bridge addresses (unit)", () => {
  const addresses: [string, () => PublicKey, string][] = [
    ["a rollup's bridge", () => bridgePda(7), "dRjnoBegw9o8DvSJ1SXTuyMfHwAWTVTUdv7w79DYThh"],
    ["an asset", () => bridgeAssetPda(bridge, k(3)), "2h8vHwY2sArDdFas7tCPZyqc44WXyfFsC5TRdDd7iuDk"],
    ["a vault", () => bridgeVaultPda(bridge, k(3)), "Ed6xyidutdQnw6r3KoNZwNMR2DheAc2vRTSTW6eKGrVJ"],
    ["a numbered deposit", () => depositPda(bridge, 4), "7dS8zqiYtcz6TvoxoRibNCzcYkjbHRWJmSMKMx5LJz69"],
    ["a claim", () => claimPda(bridge, Buffer.alloc(32, 5)), "4HqNF65nuPd5DfBUtkiH4WfoPMHcycTCaTi5XjwsWNMQ"],
    ["the rollup's half", () => rollupBridgePda(7), "5UZxgAzdtTjqujkvDRjWQ6scQQ8nEUd3Vh8BoHic4Umr"],
    [
      "a wrapped token",
      () => wrappedMintPda(new PublicKey("5UZxgAzdtTjqujkvDRjWQ6scQQ8nEUd3Vh8BoHic4Umr"), k(3)),
      "FaetkZxPgP3RJrWNnYcsCxmz54a4X3S9B8GuS295HAHw",
    ],
    ["a withdrawal record", () => withdrawalPda(7, 1)[0], "5dPRb5FkigyFthLNQohRjdHVg7SLs3VtowfJJLkAKow6"],
  ];

  for (const [what, derive, expected] of addresses) {
    it(`finds ${what} at the address its documented seeds give`, () => {
      expect(derive().toBase58()).to.equal(expected);
    });
  }
});
