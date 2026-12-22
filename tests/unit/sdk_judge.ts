import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import {
  ALL_JUDGE_CATEGORIES,
  JudgeConfig,
  createJudgeSessionIx,
  judgeCategoryMask,
  judgeSessionSpace,
  judgeStepIxs,
  readJudgeConfig,
} from "../../packages/sdk/src/judge";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const LLM = "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt";
const cfg: JudgeConfig = { dim: 288, layers: 6, heads: 6, kvHeads: 3, vocab: 1024, context: 64 };

const modelAccount = (state = 1, magic = "NMDL") => {
  const data = Buffer.alloc(96 + 32);
  data.write(magic, 0, "latin1");
  data.writeUInt32LE(state, 4);
  [288, 999, 6, 6, 3, 1024, 64].forEach((value, i) => data.writeUInt32LE(value, 100 + 4 * i));
  return data;
};

describe("judge categories (unit)", () => {
  it("sets one bit for each category by its place in the judge's list", () => {
    expect(judgeCategoryMask(["travel", "groceries", "events"])).to.equal(0b1000_0000_0101);
  });

  it("is zero for no categories", () => {
    expect(judgeCategoryMask([])).to.equal(0);
  });

  it("counts a category named twice once", () => {
    expect(judgeCategoryMask(["food", "food"])).to.equal(2);
  });

  it("has twelve bits for all of them", () => {
    expect(ALL_JUDGE_CATEGORIES).to.equal(4095);
  });
});

describe("reading a judge's settings (unit)", () => {
  it("reads them from the model that follows the account header", () => {
    expect(readJudgeConfig(modelAccount())).to.deep.equal(cfg);
  });

  for (const [what, data] of [
    ["an empty account", Buffer.alloc(0)],
    ["a header with no model after it", modelAccount().subarray(0, 96)],
    ["another kind of account", modelAccount(1, "NMPT")],
  ] as const) {
    it(`refuses ${what}`, () => {
      expect(() => readJudgeConfig(data)).to.throw("not a model account");
    });
  }

  for (const state of [0, 2]) {
    it(`refuses a model still in state ${state}, before it is locked`, () => {
      expect(() => readJudgeConfig(modelAccount(state))).to.throw("not locked yet");
    });
  }
});

describe("starting and stepping a judge session (unit)", () => {
  it("makes the session account exactly as big as the model program lays it out", () => {
    expect(judgeSessionSpace(cfg, 10)).to.equal(34_392);
  });

  it("sizes the longest reason the judge reads", () => {
    expect(judgeSessionSpace(cfg, 57)).to.equal(125_824);
  });

  for (const words of [-1, 58]) {
    it(`refuses a reason of ${words} pieces`, () => {
      expect(() => judgeSessionSpace(cfg, words)).to.throw("at most 57 pieces");
    });
  }

  it("creates the session as an account of the model program", () => {
    const ix = createJudgeSessionIx(k(1), k(2), 100, 5);

    expect(ix.data.toString("hex")).to.include("6400000000000000");
    expect(ix.data.subarray(20).toString("hex")).to.equal(new PublicKey(LLM).toBuffer().toString("hex"));
    expect(ix.keys.map((a) => a.isSigner)).to.deep.equal([true, true]);
  });

  it("asks for all the compute a transaction can have before the step", () => {
    const [budget] = judgeStepIxs(k(2), k(3), 0);

    expect(budget.data.toString("hex")).to.equal("02c05c1500");
  });

  it("sends Step with as many units as fit, the default budget and the nonce", () => {
    const [, step] = judgeStepIxs(k(2), k(3), 258);

    expect(step.programId.toBase58()).to.equal(LLM);
    expect(step.data.toString("hex")).to.equal("04ffff0000000002010000");
    expect(step.keys.map((a) => [a.isSigner, a.isWritable])).to.deep.equal([[false, true], [false, false]]);
  });

  it("wraps a nonce past 32 bits instead of failing", () => {
    const [, step] = judgeStepIxs(k(2), k(3), 4_294_967_297);

    expect(step.data.subarray(7).toString("hex")).to.equal("01000000");
  });
});
