export type Ends = "both" | "start" | "end";

export type Dealings = {
  readonly paid: number;
  readonly got: number;
  readonly last: number | null;
};

export type Moved = {
  readonly asset: string;
  readonly amount: string;
  readonly decimals: number | null;
};

export type Lookalike = {
  readonly fake: string;
  readonly imitates: string;
  readonly ends: Ends;
  readonly sig: string;
  readonly real: Dealings | null;
};

export type Fake = Lookalike & {
  readonly firstAt: number | null;
  readonly times: number;
  readonly dust: Moved;
  readonly after: number | null;
};

export type Loss = Lookalike &
  Moved & {
    readonly at: number | null;
    readonly dustFirst: boolean;
  };

export type Delegate = {
  readonly account: string;
  readonly program: string;
  readonly mint: string;
  readonly delegate: string;
  readonly allowed: string;
  readonly balance: string;
  readonly decimals: number;
  readonly any: boolean;
  readonly covers: boolean;
  readonly since: { readonly at: number | null } | null;
};

export type Closer = {
  readonly mint: string;
  readonly closer: string;
  readonly native: boolean;
  readonly lamports: string | null;
};

export type Handover = {
  readonly to: string;
  readonly time: number | null;
  readonly sig: string;
  readonly mint: string | null;
  readonly mineAgain: boolean;
};

export type History =
  | { readonly kind: "none" }
  | {
      readonly kind: "read";
      readonly read: number;
      readonly all: boolean;
      readonly from: number | null;
      readonly to: number | null;
    };

export type TokenNames = ReadonlyMap<string, string>;

export type WalletReport = {
  readonly kind: "wallet";
  readonly address: string;
  readonly handedTo: string | null;
  readonly history: History;
  readonly losses: readonly Loss[];
  readonly delegates: readonly Delegate[];
  readonly closers: readonly Closer[];
  readonly fakes: readonly Fake[];
  readonly fakeCount: number;
  readonly strangers: number;
  readonly handovers: readonly Handover[];
  readonly tokens: TokenNames;
};

export type Report =
  | WalletReport
  | { readonly kind: "token-account"; readonly wallet: string }
  | { readonly kind: "not-a-wallet"; readonly what: "mint" | "program" | "other" };
