import { allowance } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";

const PURSES = { perClient: 2, total: 100 };
const CHECKS = { perClient: 750, total: 1500 };

export type Limits = { readonly purses: Allowed; readonly checks: Allowed };

export const privateLimits = (): Limits => ({ purses: allowance({ most: PURSES }), checks: allowance({ most: CHECKS }) });
