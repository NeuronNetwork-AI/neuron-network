import { expect } from "chai";
import { canonicalJson, hashJson, newSalt, saltedHashJson } from "../../packages/sdk/src/receipts";

describe("canonical JSON and value hashes (unit)", () => {
  it("sorts keys at every depth and writes no spaces", () => {
    const value = { b: [{ z: 1, a: "x" }], a: null, B: true };

    expect(canonicalJson(value)).to.equal('{"B":true,"a":null,"b":[{"a":"x","z":1}]}');
  });

  it("drops an undefined field from an object", () => {
    expect(canonicalJson({ a: 1, gone: undefined })).to.equal('{"a":1}');
  });

  it("writes an undefined item in a list as null, keeping its place", () => {
    expect(canonicalJson([1, undefined, 3])).to.equal("[1,null,3]");
  });

  for (const bad of [NaN, Infinity, -Infinity]) {
    it(`refuses ${bad}, which JSON would silently turn into null`, () => {
      expect(() => canonicalJson({ a: bad })).to.throw("non-finite number");
    });
  }

  for (const [kind, bad] of [["bigint", 1n], ["function", () => 1], ["undefined", undefined]] as const) {
    it(`refuses a value of type ${kind}`, () => {
      expect(() => canonicalJson(bad)).to.throw(`unsupported type ${kind}`);
    });
  }

  it("hashes a value by its sorted form", () => {
    expect(hashJson({ b: 2, a: 1 })).to.equal("43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777");
  });

  it("commits to a private value with HMAC-SHA256 keyed by the salt", () => {
    const salt = Buffer.alloc(16, 7);

    expect(saltedHashJson(salt, "yes")).to.equal("cc5fcea41fe834440aa64c2008ae953c1af8dfab775562cb2c13f3a659e0d3c4");
  });

  it("gives a new 16 byte salt every time", () => {
    const first = newSalt();
    const second = newSalt();

    expect(first.length).to.equal(16);
    expect(first.equals(second)).to.equal(false);
  });
});
