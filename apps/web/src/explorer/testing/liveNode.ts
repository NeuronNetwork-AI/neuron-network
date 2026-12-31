export const LILY = "SessionOfLily";

export function liveInfo(over: object = {}) {
  const lily = { id: "lily", name: "Lily", session: LILY, lines: 2 };
  return {
    chain: 3,
    program: "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt",
    model: "ModelKey",
    cast: [lily],
    turns: [],
    ...over,
  };
}

export const QUIET_CHAIN = {
  getSlot: 40,
  getMultipleAccounts: { value: [null] },
  getSignaturesForAddress: [],
  getBlocks: [],
};
