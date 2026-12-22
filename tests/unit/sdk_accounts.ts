import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import {
  agentIdFor,
  allowancePda,
  payeePda,
  receiptLogPda,
  recordPda,
  requestPda,
  rollupStatePda,
  rulesPda,
} from "../../packages/sdk/src/accounts";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const agentId = Buffer.alloc(32, 2);

describe("program addresses (unit)", () => {
  it("derives an assistant's id from its runtime name", () => {
    expect(agentIdFor("porter").toString("hex")).to.equal("ec16aaaa5aae3de31324d4b626e32bb1ffa9f216ecb13d37be76bdf53b50bec9");
  });

  it('finds an allowance at ["allowance", owner, agent_id]', () => {
    expect(allowancePda(k(1), agentId).toBase58()).to.equal("4U79ZxHnPRPpDQLd8fdxPdJXYhTK9vn1J2AdoTtEcuc1");
  });

  it('finds a listed payee at ["payee", allowance, payee]', () => {
    expect(payeePda(k(1), k(2)).toBase58()).to.equal("2T7RGYd3zfJcvXoqZC9TpxVXUjvahxV6nujWuRWF8w4S");
  });

  it("finds a spend request by its number written as eight little-endian bytes", () => {
    expect(requestPda(k(1), 258).toBase58()).to.equal("7JaXr2oQjcDfGqddQKyjByd3TVkNGazcEHq5hX8ZpJEA");
  });

  it('finds a receipt log at ["receipts", owner, agent_id]', () => {
    expect(receiptLogPda(k(1), agentId).toBase58()).to.equal("51iAs92Xz8EBmtrJ5yVDjxLV8ZjQ4fEW5ZPqVZJBhBVf");
  });

  it('finds a wallet\'s rules at ["rules", wallet]', () => {
    expect(rulesPda(k(1)).toBase58()).to.equal("DEf2uswiDtVHKWjeKRV11hjxS6rneQSx4quMWYqyrCVj");
  });

  it('finds a wallet\'s record at ["record", wallet]', () => {
    expect(recordPda(k(1)).toBase58()).to.equal("DCkaJ9ZpQxHEdevcDxGYcTxJbQAumADKVXampoBsp5NQ");
  });

  it('finds a rollup\'s settlement state at ["rollup", chain_id]', () => {
    expect(rollupStatePda(7).toBase58()).to.equal("HKGpK2JSgJVEA3UVSHxAWodUujtsqG5Jgi55HiymcenG");
  });
});
