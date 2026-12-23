import type { PublicKey } from "@solana/web3.js";
import type { StorySession } from "../model-client/index.cjs";

export declare const PROGRAM_ID: PublicKey;
export declare const DONE: { readonly running: 0; readonly ended: 1; readonly full: 2; readonly limit: 3 };
export declare const LaneSession: typeof StorySession;
