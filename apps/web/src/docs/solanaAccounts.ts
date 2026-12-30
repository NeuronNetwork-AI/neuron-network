export const LLM_PROGRAM = "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt";
export const MODEL_ACCOUNT = "HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b";
export const STORY_ACCOUNT = "FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx";
export const FINGERPRINT_ACCOUNT = "DSxchsKqUd297p7DN93BTeZapUX5Lkf8Ny4MjoW3nkVH";

export function explorerAddressOf(account: string): string {
  return `https://explorer.solana.com/address/${account}`;
}
