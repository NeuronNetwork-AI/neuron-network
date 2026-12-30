import type { Signed } from "../pair/sign.ts";

export type SignedBy = Signed & { readonly machine: string };
export type TwoSigned = readonly [SignedBy, SignedBy];
export type WrongMark = { readonly wrong: SignedBy; readonly agreed: TwoSigned };

export type NoAnswer = "bad-group" | "line-full" | "no-machines-left" | "machines-disagree" | "unreadable";

export type Order =
  | { readonly do: "answer"; readonly question: string; readonly machines: readonly string[] }
  | { readonly do: "sign"; readonly question: string; readonly attempt: number; readonly machines: readonly [string, string]; readonly at: number }
  | { readonly do: "stop"; readonly question: string; readonly machines: readonly string[] }
  | { readonly do: "deliver"; readonly question: string; readonly agreed: TwoSigned; readonly at: number }
  | { readonly do: "check-again"; readonly question: string }
  | { readonly do: "tell-no-answer"; readonly question: string; readonly why: NoAnswer }
  | { readonly do: "retest"; readonly machines: readonly string[] }
  | { readonly do: "pass-over"; readonly question: string; readonly machine: string }
  | { readonly do: "mark-late"; readonly question: string; readonly machine: string }
  | { readonly do: "mark-wrong"; readonly mark: WrongMark };
