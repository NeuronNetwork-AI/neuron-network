import { ago } from "../format/time.ts";
import type { Entry, Shown } from "../words/shownValue.ts";

export function shownText(shown: Shown): string {
  switch (shown.kind) {
    case "dash":
      return "—";
    case "empty":
      return "empty";
    case "money":
      return `${shown.amount} (${shown.raw})`;
    case "seconds":
      return shown.aside ? `${shown.text} ${shown.aside}` : shown.text;
    case "time":
      return ago(shown.unix, Date.now());
    case "entries":
      return shown.entries.map((entry) => entry.label + shownText(entry.shown)).join("");
    case "address":
    case "hex":
    case "inUse":
    case "text":
      return shown.text;
  }
}

export const pairs = (entries: readonly Entry[]) =>
  entries.map((entry) => [entry.label, shownText(entry.shown)]);
