import type { PicksDesk } from "./PicksDesk.ts";
import { loadOpening } from "./picksServer.ts";
import type { PicksState, StartNote } from "./picksState.ts";

function restingNote({ opening, me }: PicksState): StartNote {
  if (opening.kind !== "open") return { kind: "closed" };
  return me ? { kind: "picking", address: me.address } : { kind: "free" };
}

export function settleStart(desk: PicksDesk, told?: string): void {
  const state = desk.state();
  const note: StartNote = told ? { kind: "told", text: told } : restingNote(state);
  desk.change({ start: { hasWallet: state.me !== null, note, choices: [] } });
}

export function noteAtStart(desk: PicksDesk, note: StartNote): void {
  desk.change({ start: { ...desk.state().start, note } });
}

export async function openPicks(desk: PicksDesk): Promise<void> {
  const opening = await loadOpening(desk.server);
  if (opening.kind === "unknown") return noteAtStart(desk, { kind: "unanswered" });
  desk.change({ opening });
  settleStart(desk);
}

export function tryAgain(desk: PicksDesk): void {
  noteAtStart(desk, { kind: "checking" });
  void openPicks(desk);
}

export function adoptWallet(desk: PicksDesk): void {
  const wallet = desk.wallet.current();
  const { me, opening } = desk.state();
  if (!wallet || me) return;
  desk.change({ me: wallet });
  if (opening.kind !== "unknown") settleStart(desk);
}

export function disconnect(desk: PicksDesk): void {
  desk.change({ me: null, dealt: null });
  desk.wallet.forget();
  settleStart(desk);
}
