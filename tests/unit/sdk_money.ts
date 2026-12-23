import { expect } from "chai";
import { formatAmount, toBaseUnits } from "../../packages/sdk/src/money";

describe("turning a typed amount into base units (unit)", () => {
  it("reads two cents of a six decimal token as twenty thousand base units", () => {
    expect(toBaseUnits("0.02", 6)).to.equal(20_000n);
  });

  it("ignores space around the amount", () => {
    expect(toBaseUnits("  5 \n", 6)).to.equal(5_000_000n);
  });

  it("takes exactly as many decimal places as the token has", () => {
    expect(toBaseUnits("0.000001", 6)).to.equal(1n);
  });

  it("refuses one decimal place more than the token has", () => {
    expect(() => toBaseUnits("0.0000001", 6)).to.throw('"0.0000001" has more than 6 decimal places');
  });

  it("keeps every digit of an amount too large for a floating point number", () => {
    expect(toBaseUnits("9007199254.740993", 6)).to.equal(9_007_199_254_740_993n);
  });

  it("reads a whole number for a token with no decimals", () => {
    expect(toBaseUnits("7", 0)).to.equal(7n);
  });

  for (const typed of ["", "   ", "-1", "1e3", ".5", "5.", "1,000", "$5", "0x10", "1.2.3"]) {
    it(`refuses ${JSON.stringify(typed)} as an amount`, () => {
      expect(() => toBaseUnits(typed, 6)).to.throw("Invalid amount");
    });
  }
});

describe("showing base units as money (unit)", () => {
  it("drops trailing zeros past two decimals", () => {
    expect(formatAmount(20_000n, 6)).to.equal("$0.02");
  });

  it("shows two decimals on a whole amount", () => {
    expect(formatAmount(5_000_000n, 6)).to.equal("$5.00");
  });

  it("keeps the smallest unit visible", () => {
    expect(formatAmount(1n, 6)).to.equal("$0.000001");
  });

  it("puts the minus sign before the symbol", () => {
    expect(formatAmount(-1_500_000n, 6)).to.equal("-$1.50");
  });

  it("uses the symbol it is given", () => {
    expect(formatAmount(1_500_000_000n, 9, "SOL ")).to.equal("SOL 1.50");
  });
});
