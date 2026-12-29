import type { LenderBalances } from "../../lending/lender-checks.ts";

export const lendersWho = (isHolder: (wallet: string) => boolean): LenderBalances => ({ followLenders: () => undefined, lenderVerdict: async (wallet) => ({ ok: isHolder(wallet) }) });
