import { currentPane, isHome } from "../conversation/conversation.ts";
import type { TerminalState } from "./state.ts";

export type HeldTitle = { readonly title: string; readonly pane: number };

export function titleOf({ conversation, recents, heldTitle }: TerminalState): string {
  if (!conversation.chat && heldTitle && heldTitle.pane === conversation.panes.at(-1)?.key)
    return heldTitle.title;
  if (isHome(conversation)) return "";
  const recent = recents.find((candidate) => candidate.id === conversation.chat);
  const first = currentPane(conversation).find((entry) => entry.kind === "turn");
  return recent?.title || first?.turn.text || "";
}
