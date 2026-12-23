import type { CastFile, Character, Speaker } from "./characters.ts";
import type { Guest } from "./ports.ts";

const GUEST_VOICES_MAX = 200;
const LINES_KEPT = 50;

export type Voice = Speaker & {
  likes: string[];
  lines: string[];
  tokens: number;
  spoken?: number | undefined;
  chainLines?: number | undefined;
  spokeAt?: number | undefined;
  guest?: Guest;
};
export type CastVoice = Voice & Character;
export type GuestVoice = Voice & { guest: Guest };
export type StoryVoices = { cast: CastVoice[]; narrator: Voice; all: (CastVoice | Voice)[] };
export type SavedVoice = { id: string; likes: string[]; lines: string[]; spoken: number; tokens: number; spokeAt: number | null; chainLines: number };

export function castVoices({ characters, narrator }: Pick<CastFile, "characters" | "narrator">): StoryVoices {
  const cast = characters.map((character) => ({ ...character, likes: [], lines: [], tokens: 0 }));
  const teller = { ...narrator, likes: [], lines: [], tokens: 0 };
  return { cast, narrator: teller, all: [...cast, teller] };
}

export const savedVoices = (voices: Voice[]): SavedVoice[] =>
  voices.map(({ id, likes, lines, spoken, tokens, spokeAt, chainLines }) => ({ id, likes, lines, spoken: spoken || 0, tokens, spokeAt: spokeAt ?? null, chainLines: chainLines || 0 }));

export function restoreVoices(voices: Voice[], saved: SavedVoice[], { sameChain }: { sameChain: boolean }): void {
  for (const { id, likes, lines, spoken, tokens, spokeAt, chainLines } of saved) {
    const voice = voices.find((known) => known.id === id);
    if (voice) Object.assign(voice, { likes, lines, spoken, tokens, spokeAt: spokeAt ?? undefined, chainLines: sameChain ? chainLines || 0 : 0 });
  }
}

export function trimLines(voices: Voice[]): void {
  for (const { lines } of voices) if (lines.length > LINES_KEPT) lines.splice(0, lines.length - LINES_KEPT);
}

export type GuestVoices = { voiceFor: (guest: Guest) => GuestVoice; all: () => GuestVoice[] };

export function guestVoices(staying: (wallet: string) => unknown): GuestVoices {
  const kept = new Map<string, GuestVoice>();
  const dropThoseWhoLeft = (): void => {
    for (const wallet of [...kept.keys()]) if (!staying(wallet)) kept.delete(wallet);
  };
  return {
    voiceFor: (guest) => {
      const known = kept.get(guest.wallet);
      if (known?.name === guest.name) {
        known.guest = guest;
        return known;
      }
      const voice = { id: "guest", name: guest.name, handle: guest.name.toLowerCase(), color: "guest", likes: [], lines: [], tokens: 0, guest };
      kept.set(guest.wallet, voice);
      if (kept.size > GUEST_VOICES_MAX) dropThoseWhoLeft();
      return voice;
    },
    all: () => [...kept.values()],
  };
}
