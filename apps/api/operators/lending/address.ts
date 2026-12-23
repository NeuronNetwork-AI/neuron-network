import { walletBytes } from "../../signatures/index.ts";

export const isAddress = (text: unknown): text is string => walletBytes(text) !== null;
