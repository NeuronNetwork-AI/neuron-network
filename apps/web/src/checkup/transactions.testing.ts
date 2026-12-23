export const OWNER = "So11111111111111111111111111111111111111112";
export const VOTE = "Vote111111111111111111111111111111111111111";
export const RENT = "SysvarRent111111111111111111111111111111111";
export const CLOCK = "SysvarC1ock11111111111111111111111111111111";
export const ZERO_HASH = "1".repeat(32);

export const OWNER_HEX = "069b8857feab8184fb687f634618c035dac439dc1aeb3b5598a0f00000000001";
export const VOTE_HEX = "0761481d357474bb7c4d7624ebd3bdb3d8355e73d11043fc0da3538000000000";
export const RENT_HEX = "06a7d517192c5c51218cc94c3d4af17f58daee089ba1fd44e3dbd98a00000000";
export const CLOCK_HEX = "06a7d51718c774c928566398691d5eb68b5eb8a39b4b6d5c73555b2100000000";
export const TOKEN_HEX = "06ddf6e1d765a193d9cbe146ceeb79ac1cb485ed5f5b37913a8cf5857eff00a9";
export const TOKEN_2022_HEX = "06ddf6e1ee758fde18425dbce46ccddab61afc4d83b90d27febdf928d8a18bfc";

export const EMPTY_SIGNATURE_HEX = "00".repeat(64);

export const ONE_REVOKE_HEX = [
  "01",
  EMPTY_SIGNATURE_HEX,
  "010001",
  "03",
  OWNER_HEX,
  VOTE_HEX,
  TOKEN_HEX,
  "00".repeat(32),
  "01",
  "020201000105",
].join("");

export function hexOf(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}
