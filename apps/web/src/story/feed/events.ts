export type Model = {
  readonly name: string | null;
  readonly sha256: string;
  readonly bytes: number;
  readonly program: string;
  readonly partCount: number;
  readonly isShared: boolean;
  readonly isGenesis: boolean;
};

export type CastSeed = {
  readonly id: string;
  readonly name: string;
  readonly handle: string;
  readonly color: string;
  readonly persona: string | null;
  readonly traits: readonly string[];
  readonly session: string | null;
  readonly lines: number;
  readonly tokens: number;
};

export type CastChange = {
  readonly id: string;
  readonly persona: string | null;
  readonly traits: readonly string[];
};

export type ReaderSeed = {
  readonly name: string;
  readonly about: string;
  readonly by: string | null;
  readonly wallet: string;
  readonly lines: number;
  readonly isPlaying: boolean;
  readonly isArriving: boolean;
};

export type Guest = {
  readonly name: string;
  readonly about: string;
  readonly wallet: string | null;
  readonly by: string | null;
  readonly isArriving: boolean;
  readonly said: number | null;
};

export type Ask = {
  readonly id: string;
  readonly by: string;
  readonly text: string;
  readonly isAskedAgain: boolean;
};

export type AskRules = { readonly max: number };

export type GuestRules = {
  readonly nameMin: number;
  readonly nameMax: number;
  readonly traits: readonly string[];
  readonly types: readonly string[];
  readonly loves: readonly string[];
};

export type Hello = {
  readonly type: "hello";
  readonly run: string | null;
  readonly isResume: boolean;
  readonly chain: number | null;
  readonly model: Model;
  readonly cast: readonly CastSeed[];
  readonly asks: AskRules | null;
  readonly takesPicks: boolean;
  readonly guests: GuestRules | null;
  readonly readers: readonly ReaderSeed[];
};

export type Turn = {
  readonly type: "turn";
  readonly n: number;
  readonly who: string;
  readonly kind: string;
  readonly name: string | null;
  readonly guest: Guest | null;
  readonly ask: Ask | null;
};

export type Work = {
  readonly type: "work";
  readonly n: number;
  readonly txs: number;
  readonly isAgain: boolean;
  readonly isReading: boolean;
  readonly isOnLane: boolean;
};

export type Pass = {
  readonly type: "pass";
  readonly n: number;
  readonly who: string;
  readonly guest: Guest | null;
  readonly ask: Ask | null;
};

export type End = {
  readonly type: "end";
  readonly n: number;
  readonly who: string;
  readonly line: string;
  readonly firstSlot: number;
  readonly lastSlot: number;
  readonly answerSlot: number | null;
  readonly stepTxs: number;
  readonly tokens: number;
  readonly session: string | null;
  readonly promptTx: string;
  readonly guest: Guest | null;
  readonly ask: Ask | null;
};

export type Chain = {
  readonly type: "chain";
  readonly chain: number | null;
  readonly isUpdate: boolean;
  readonly isKept: boolean;
  readonly model: Model;
  readonly cast: readonly CastSeed[];
};

export type FeedEvent =
  | Hello
  | Turn
  | Work
  | Pass
  | End
  | Chain
  | { readonly type: "text"; readonly n: number; readonly text: string }
  | { readonly type: "retry"; readonly n: number }
  | { readonly type: "skip"; readonly n: number; readonly who: string }
  | { readonly type: "cast"; readonly cast: readonly CastChange[] }
  | { readonly type: "readers"; readonly readers: readonly ReaderSeed[] }
  | { readonly type: "chapter"; readonly chapter: number; readonly opening: string | null }
  | { readonly type: "pause" }
  | { readonly type: "other" };
