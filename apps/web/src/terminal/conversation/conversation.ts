import type { Content, Entry, Pane } from "./entry.ts";
import type { Turn } from "./turn.ts";

export type Conversation = {
  readonly chat: string | null;
  readonly chatModel: string | null;
  readonly isBusy: boolean;
  readonly sending: number | null;
  readonly panes: readonly Pane[];
  readonly numbered: ReadonlyMap<number, number>;
  readonly nextKey: number;
};

export const NEW_CONVERSATION: Conversation = {
  chat: null,
  chatModel: null,
  isBusy: false,
  sending: null,
  panes: [{ key: 0, entries: [] }],
  numbered: new Map(),
  nextKey: 1,
};

export const currentPane = ({ panes }: Conversation): readonly Entry[] =>
  panes.at(-1)?.entries ?? [];

export const hasLines = ({ panes }: Conversation) => panes.some((pane) => pane.entries.length > 0);

export const isHome = (conversation: Conversation) => !conversation.chat && !hasLines(conversation);

export function changeCurrentPane(
  conversation: Conversation,
  change: (entries: readonly Entry[]) => readonly Entry[],
): Conversation {
  const last = conversation.panes.length - 1;
  const panes = conversation.panes.map((pane, index) =>
    index === last ? { ...pane, entries: change(pane.entries) } : pane,
  );
  return { ...conversation, panes };
}

export function added(conversation: Conversation, content: Content, isNew = true): Conversation {
  const entry = { ...content, key: conversation.nextKey, isNew };
  const next = changeCurrentPane(conversation, (entries) => [...entries, entry]);
  return { ...next, nextKey: conversation.nextKey + 1 };
}

export function withNewPane(conversation: Conversation): Conversation {
  const pane = { key: conversation.nextKey, entries: [] };
  const { panes, nextKey } = conversation;
  return { ...conversation, panes: [...panes, pane], nextKey: nextKey + 1 };
}

export function cleared(conversation: Conversation): Conversation {
  const empty = { ...conversation, panes: [], numbered: new Map<number, number>() };
  return withNewPane(empty);
}

function changedEntry(entry: Entry, change: (turn: Turn) => Turn): Entry {
  return entry.kind === "turn" ? { ...entry, turn: change(entry.turn) } : entry;
}

export function changeTurn(
  conversation: Conversation,
  key: number | undefined,
  change: (turn: Turn) => Turn,
): Conversation {
  const panes = conversation.panes.map((pane) => {
    if (!pane.entries.some((entry) => entry.key === key)) return pane;
    const entries = pane.entries.map((entry) =>
      entry.key === key ? changedEntry(entry, change) : entry,
    );
    return { ...pane, entries };
  });
  return { ...conversation, panes };
}

export function turnOf(conversation: Conversation, key: number | undefined): Turn | null {
  const entries = conversation.panes.flatMap((pane) => pane.entries);
  const entry = entries.find((candidate) => candidate.key === key);
  return entry?.kind === "turn" ? entry.turn : null;
}

export function removed(conversation: Conversation, key: number): Conversation {
  const panes = conversation.panes.map((pane) => ({
    ...pane,
    entries: pane.entries.filter((entry) => entry.key !== key),
  }));
  return { ...conversation, panes };
}

export function hasNewEntries(before: Conversation, after: Conversation): boolean {
  const shown = new Set(before.panes.flatMap((pane) => pane.entries));
  return after.panes.some((pane) => pane.entries.some((entry) => !shown.has(entry)));
}
