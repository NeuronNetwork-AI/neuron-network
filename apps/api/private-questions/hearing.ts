import type { SignedBy } from "../../../packages/private-question/relay/index.ts";
import type { Debt } from "./owed.ts";
import type { FromMachine } from "./schemas.ts";

export type Writing = Extract<FromMachine, { tell: "started" | "piece" }>;
export type Ending = "written" | "refused";

export interface Hearing {
  wrote(debt: Debt, writing: Writing): void | Promise<void>;
  ended(debt: Debt, how: Ending): void;
  signed(debt: Debt, attempt: number, signed: SignedBy): Promise<void>;
  late(debt: Debt): void;
}
