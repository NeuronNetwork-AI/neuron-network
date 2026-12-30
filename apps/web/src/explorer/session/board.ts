import { ValueStore } from "../../state/ValueStore.ts";
import type { GlossaryFacts } from "../words/glossaryFacts.ts";
import type { Screen } from "./screen.ts";

export type Connection = {
  readonly state: "idle" | "wait" | "live" | "ok" | "bad";
  readonly name: string;
  readonly since: number;
  readonly said: string;
};

export type Network = {
  readonly endpoint: string;
  readonly live: string;
  readonly token: string;
  readonly fellBack: boolean;
  readonly lane: boolean;
  readonly hasKeys: boolean;
  readonly form: number;
};

export type Snapshot = {
  readonly screen: Screen;
  readonly network: Network | null;
  readonly connection: Connection;
  readonly panelOpen: boolean;
  readonly facts: GlossaryFacts | null;
  readonly focusRequest: number;
};

export type Board = ValueStore<Snapshot>;

export const BLANK: Snapshot = {
  screen: { kind: "empty" },
  network: null,
  connection: { state: "idle", name: "", since: 0, said: "" },
  panelOpen: false,
  facts: null,
  focusRequest: 0,
};

export const createBoard = (): Board => new ValueStore(BLANK);
