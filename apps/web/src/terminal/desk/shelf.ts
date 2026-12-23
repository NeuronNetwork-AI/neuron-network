import { RECENTS_KEY } from "../memory/keys.ts";
import { newestFirst, parseRecents, withStarted, withTurns } from "../memory/recents.ts";
import type { Recent } from "../memory/recents.ts";
import type { KeptTurn } from "../conversation/reply.ts";
import { nameOf } from "../models/choice.ts";
import type { Desk } from "./Desk.ts";

export const readRecents = (desk: Desk) => parseRecents(desk.device.read(RECENTS_KEY));

export function showRecents(desk: Desk): void {
  desk.change({ recents: readRecents(desk) });
}

function save(desk: Desk, list: readonly Recent[]): void {
  desk.device.write(RECENTS_KEY, JSON.stringify(newestFirst(list)));
  showRecents(desk);
}

export function clearRecents(desk: Desk): void {
  desk.device.remove(RECENTS_KEY);
  desk.change({ heldTitle: null });
  showRecents(desk);
}

function listed(desk: Desk, id: string, title: string, model: string | null) {
  const name = nameOf(desk.state().models, model, "");
  return { id, title, model, name, at: Date.now() };
}

export function startRecent(desk: Desk, id: string, title: string, model: string | null): void {
  save(desk, withStarted(readRecents(desk), listed(desk, id, title, model)));
}

export function keepTurns(
  desk: Desk,
  id: string,
  finished: readonly KeptTurn[],
  firstText: string,
): void {
  const unlisted = listed(desk, id, firstText, desk.state().conversation.chatModel);
  const list = withTurns(readRecents(desk), unlisted, finished);
  if (list) save(desk, list);
}
