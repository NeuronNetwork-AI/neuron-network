import type { BarDesk } from "./BarDesk.ts";
import type { BarState } from "./barState.ts";
import type { BarRefs } from "./useBarEffects.ts";

export type BarProps = {
  readonly desk: BarDesk;
  readonly state: BarState;
};

export type BarPartProps = BarProps & { readonly refs: BarRefs };
