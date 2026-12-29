import { changeCurrentPane } from "../conversation/conversation.ts";
import { withoutBringing } from "../conversation/endings.ts";
import type { Entry } from "../conversation/entry.ts";
import type { Desk } from "./Desk.ts";
import { converse, note } from "./speak.ts";

const GIVE_UP_MS = 10_000;

function notBrought(entry: Entry): Entry {
  if (entry.kind !== "note" || entry.note.kind !== "bringing") return entry;
  return { ...entry, note: { kind: "not-brought" } };
}

export function bring(desk: Desk): void {
  note(desk, { kind: "bringing" });
  desk.stopBringing = desk.timers.later(GIVE_UP_MS, () =>
    converse(desk, (conversation) =>
      changeCurrentPane(conversation, (entries) => entries.map(notBrought)),
    ),
  );
}

export function stopBringing(desk: Desk): void {
  desk.stopBringing();
  converse(desk, withoutBringing);
}
