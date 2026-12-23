import { expect } from "chai";
import { merkleProof, merkleRoot, verifyMerkleProof } from "../../packages/sdk/src/receipts";

const leaf = (n: number) => Buffer.alloc(32, n);
const hex = (h: string) => Buffer.from(h, "hex");

const ONE_TWO = "b331da6ec49d4547d9942a6727e5123f69bed5a0b97ac171cfbfd6201431fcfa";
const THREE_FOUR = "c673db2a8154b3024bf1bb380e1242f712bb5696d69dfda6b1d3fb2d7fd7f671";
const ROOT_OF_THREE = "30a02c023aa9f351be86615ceedfd51bc34d9a2a003174b4132ea26e5c2d0417";
const ROOT_OF_FIVE = "6ff0c6808a81ea1b1baaf8ea3bba84644330f485b1b48f097bfde8b76fc02e7c";

const five = () => [leaf(1), leaf(2), leaf(3), leaf(4), leaf(5)];

describe("receipt Merkle trees (unit)", () => {
  it("has no root for no leaves", () => {
    expect(() => merkleRoot([])).to.throw("no leaves");
  });

  it("makes the only leaf the root", () => {
    expect(merkleRoot([leaf(1)]).equals(leaf(1))).to.equal(true);
  });

  it("hashes two leaves behind the node prefix", () => {
    expect(merkleRoot([leaf(1), leaf(2)]).toString("hex")).to.equal(ONE_TWO);
  });

  it("carries the third of three leaves up unchanged rather than doubling it", () => {
    expect(merkleRoot([leaf(1), leaf(2), leaf(3)]).toString("hex")).to.equal(ROOT_OF_THREE);
  });

  it("carries the fifth of five leaves up two levels", () => {
    expect(merkleRoot(five()).toString("hex")).to.equal(ROOT_OF_FIVE);
  });

  it("proves the promoted last leaf of five with its one sibling", () => {
    const proof = merkleProof(five(), 4);

    expect(proof.map((p) => p.toString("hex"))).to.have.length(1);
    expect(verifyMerkleProof(leaf(5), 4, 5, proof, hex(ROOT_OF_FIVE))).to.equal(true);
  });

  it("proves a middle leaf with a sibling at every level", () => {
    const proof = merkleProof(five(), 1);

    expect(proof.map((p) => p.toString("hex"))).to.deep.equal([
      "0101010101010101010101010101010101010101010101010101010101010101",
      THREE_FOUR,
      "0505050505050505050505050505050505050505050505050505050505050505",
    ]);
  });

  it("proves a single leaf with an empty proof", () => {
    expect(merkleProof([leaf(1)], 0)).to.deep.equal([]);
    expect(verifyMerkleProof(leaf(1), 0, 1, [], leaf(1))).to.equal(true);
  });

  for (const index of [-1, 3]) {
    it(`makes no proof for position ${index} of three leaves`, () => {
      expect(() => merkleProof([leaf(1), leaf(2), leaf(3)], index)).to.throw("index out of range");
    });
  }
});

describe("checking a receipt Merkle proof (unit)", () => {
  const root = hex(ROOT_OF_THREE);
  const proofOfFirst = () => [leaf(2), leaf(3)];

  it("accepts the leaf at its own place", () => {
    expect(verifyMerkleProof(leaf(1), 0, 3, proofOfFirst(), root)).to.equal(true);
  });

  for (const index of [1, 2, 3, -1, 0.5]) {
    it(`refuses the first leaf's proof used at position ${index}`, () => {
      expect(verifyMerkleProof(leaf(1), index, 3, proofOfFirst(), root)).to.equal(false);
    });
  }

  for (const count of [0, -3, 2.5]) {
    it(`refuses a tree said to hold ${count} leaves`, () => {
      expect(verifyMerkleProof(leaf(1), 0, count, proofOfFirst(), root)).to.equal(false);
    });
  }

  it("refuses a proof with one hash missing", () => {
    expect(verifyMerkleProof(leaf(1), 0, 3, [leaf(2)], root)).to.equal(false);
  });

  it("refuses a proof with one hash too many", () => {
    expect(verifyMerkleProof(leaf(1), 0, 3, [...proofOfFirst(), leaf(4)], root)).to.equal(false);
  });

  it("refuses the leaf against another root", () => {
    expect(verifyMerkleProof(leaf(1), 0, 3, proofOfFirst(), hex(ONE_TWO))).to.equal(false);
  });
});
