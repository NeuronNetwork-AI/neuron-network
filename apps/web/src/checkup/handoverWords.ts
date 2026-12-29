import type { Group } from "./groups.ts";
import type { Handover, TokenNames } from "./report.ts";
import { tokenName } from "./words.ts";

const NAMES_SHOWN = 6;

function backWords(back: number, all: number): string {
  if (!back) return "";
  if (back === all) return "They are yours again now, empty. ";
  return `${back} of them ${back === 1 ? "is" : "are"} yours again now, empty. `;
}

export function handoverWords(group: Group<Handover>, tokens: TokenNames): string {
  const names = [...new Set(group.map(({ mint }) => tokenName(mint, tokens)))];
  const more = names.length > NAMES_SHOWN ? ` and ${names.length - NAMES_SHOWN} more` : "";
  const back = group.filter(({ mineAgain }) => mineAgain).length;
  return `${names.slice(0, NAMES_SHOWN).join(", ")}${more}. ${backWords(back, group.length)}`;
}
