import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { JudgeConfig, readJudgeSession } from "../../packages/sdk/src/judge";

const cfg: JudgeConfig = { dim: 288, layers: 6, heads: 6, kvHeads: 3, vocab: 1024, context: 64 };
const PIECES_AT = 1_280;

const session = (pieces: number[], promptLength: number, magic = "NSS1") => {
  const data = Buffer.alloc(PIECES_AT + 128);
  data.fill(1, 0, 32);
  data.write(magic, 32, "latin1");
  data.writeUInt32LE(pieces.length, 32 + 16);
  data.writeUInt32LE(promptLength, 32 + 20);
  data.fill(2, 32 + 64, 32 + 96);
  pieces.forEach((piece, i) => data.writeUInt16LE(piece, PIECES_AT + 2 * i));
  return data;
};
const verdictAfterPrompt = (...answer: number[]) => readJudgeSession(session([1, 263, 262, ...answer], 3), cfg).verdict;

describe("reading a judge session (unit)", () => {
  it("has no verdict while only the prompt is there", () => {
    expect(verdictAfterPrompt()).to.equal(null);
  });

  for (const [piece, verdict] of [[259, "approve"], [260, "ask"], [261, "block"]] as const) {
    it(`reads piece ${piece} after the prompt as ${verdict}`, () => {
      expect(verdictAfterPrompt(piece, 1)).to.equal(verdict);
    });
  }

  for (const piece of [1, 300]) {
    it(`asks the owner when the judge answers with piece ${piece}`, () => {
      expect(verdictAfterPrompt(piece)).to.equal("ask");
    });
  }

  it("does not take a verdict piece inside the prompt as the answer", () => {
    expect(readJudgeSession(session([1, 259, 262], 3), cfg).verdict).to.equal(null);
  });

  it("returns who started it, which judge it runs and every piece", () => {
    const state = readJudgeSession(session([1, 263, 262, 261], 3), cfg);

    expect(state.authority.toBuffer().equals(Buffer.alloc(32, 1))).to.equal(true);
    expect(state.judge.equals(new PublicKey(Buffer.alloc(32, 2)))).to.equal(true);
    expect(state.pieces).to.deep.equal([1, 263, 262, 261]);
    expect(state.promptLength).to.equal(3);
  });

  for (const [what, data] of [
    ["an account nobody has started", Buffer.alloc(PIECES_AT + 128)],
    ["another kind of account", session([1], 1, "NMDL")],
    ["an account too short to hold a session", session([], 0).subarray(0, 100)],
    ["an empty account", Buffer.alloc(0)],
  ] as const) {
    it(`refuses ${what}`, () => {
      expect(() => readJudgeSession(data, cfg)).to.throw("not a started session");
    });
  }
});
