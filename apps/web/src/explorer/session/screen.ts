import type { LiveChain } from "../live/liveChain.ts";
import type { Directory } from "../programs/labels.ts";
import type { AddressReport } from "../reads/address.ts";
import type { BlockReport } from "../reads/block.ts";
import type { HomeReport } from "../reads/home.ts";
import type { TransactionReport } from "../reads/transaction.ts";
import type { FailureWords } from "../words/failureWords.ts";
import type { PhaseTable } from "../words/phaseStages.ts";
import type { LiveRead } from "./liveRead.ts";
import type { Route } from "./route.ts";
import type { TxRow } from "./txRows.ts";

export type Surroundings = {
  readonly from: string;
  readonly onDevnet: boolean;
  readonly drawnAt: number;
  readonly firstSection: number;
  readonly directory: Directory;
};

export type NetworkKind = "live" | "devnet" | "other";

export type LiveScreen = {
  readonly kind: "live";
  readonly chain: LiveChain;
  readonly read: LiveRead;
  readonly lastTime: number | undefined;
  readonly phaseTable: PhaseTable | undefined;
  readonly fresh: ReadonlySet<string>;
};

export type ScreenBody =
  | LiveScreen
  | { readonly kind: "refused" }
  | {
      readonly kind: "waiting";
      readonly route: Route;
      readonly title: string;
      readonly network: NetworkKind;
    }
  | {
      readonly kind: "home";
      readonly heading: string;
      readonly report: HomeReport;
      readonly rows: readonly TxRow[];
      readonly fresh: ReadonlySet<string>;
    }
  | { readonly kind: "block"; readonly report: BlockReport; readonly onLive: boolean }
  | { readonly kind: "transaction"; readonly report: TransactionReport }
  | {
      readonly kind: "address";
      readonly report: AddressReport;
      readonly onLive: boolean;
      readonly rows: readonly TxRow[];
      readonly phaseTable: PhaseTable | undefined;
    }
  | {
      readonly kind: "failure";
      readonly title: string;
      readonly isHome: boolean;
      readonly words: FailureWords;
    };

export type Screen = { readonly kind: "empty" } | (Surroundings & ScreenBody);
