import { aboutOf, NAME_MAX, NAME_MIN, TRAITS, TYPES } from "./character.ts";
import type { CharacterSheet } from "./character.ts";
import { DISPLAY_MAX, DISPLAY_MIN } from "./display-name.ts";

const HEADER = "Neuron Network: my profile";
const FOOTER = "Signing this costs nothing and moves no funds. Your profile and wallet address are public.";
const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const TIME = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z";
const DISPLAY = `[A-Za-z0-9 _-]{${DISPLAY_MIN},${DISPLAY_MAX}}`;
const NAME = `[A-Z][a-z]{${NAME_MIN - 1},${NAME_MAX - 1}}`;

const MESSAGE = new RegExp(
  `^${HEADER}\\n\\n(?:Name: (${DISPLAY})\\n)?Character: (${NAME}), a (${TRAITS.join("|")}) (${TYPES.join("|")}) who loves ([a-z ]{1,24})\\nSend it into the story: (yes|no)\\n\\nWallet: (${ADDRESS})\\nChain: (${ADDRESS})\\nTime: (${TIME})\\n\\n${FOOTER.replaceAll(".", "\\.")}$`
);

export type ProfileMessage = { name: string | null; character: CharacterSheet; visit: boolean; wallet: string; chain: string; time: string };

export function buildMessage({ name, character, visit, wallet, chain, time }: ProfileMessage): string {
  const nameLine = name ? `Name: ${name}\n` : "";
  return `${HEADER}\n\n${nameLine}Character: ${character.name}, ${aboutOf(character)}\nSend it into the story: ${visit ? "yes" : "no"}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

export function parseMessage(message: unknown): ProfileMessage | null {
  const found = typeof message === "string" ? MESSAGE.exec(message) : null;
  if (!found) return null;
  const [, display, name = "", trait = "", type = "", love = "", visit, wallet = "", chain = "", time = ""] = found;
  const said = { name: display ?? null, character: { name, trait, type, love }, visit: visit === "yes", wallet, chain, time };
  return buildMessage(said) === message ? said : null;
}
