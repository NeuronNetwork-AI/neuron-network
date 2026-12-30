import type { VisitKept } from "./profiles.ts";

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f\u2028\u2029]+/g;
const DESCRIPTION_MAX_CHARS = 200;
const ALT_MAX_CHARS = 400;

export type Moment = { name: string; about: string | null; who: string | null; line: string };
export type PreviewWords = { title: string; description: string; alt: string };

const onOneLine = (text: string): string => text.replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim();
const cutAtAWord = (text: string, maxChars: number): string => (text.length <= maxChars ? text : `${text.slice(0, maxChars - 1).replace(/\s+\S*$/, "")}…`);

export function momentOf({ name, about, lines }: VisitKept): Moment | null {
  const written = lines.map(({ who, line }) => ({ who, line: onOneLine(line) })).filter(({ line }) => line);
  const shown = written.find(({ who }) => who === name) ?? written.find(({ who }) => !who) ?? written[0];
  return shown ? { name, about, ...shown } : null;
}

export function previewWords({ name, about, who, line }: Moment): PreviewWords {
  const title = `${name} is in the live story`;
  if (who === name) {
    return {
      title,
      description: cutAtAWord(`${name}, ${about}, said: “${line}” Every word is chosen on chain.`, DESCRIPTION_MAX_CHARS),
      alt: cutAtAWord(`${name}, ${about}. ${name} said: ${line}`, ALT_MAX_CHARS),
    };
  }
  return {
    title,
    description: cutAtAWord(`${name}, ${about}, came into the story. Every word is chosen on chain.`, DESCRIPTION_MAX_CHARS),
    alt: cutAtAWord(`${name}, ${about}, comes into the story. The narrator wrote: ${line}`, ALT_MAX_CHARS),
  };
}

export const postWords = ({ name, about }: Moment): string => `Meet ${name}, ${about}. I put ${name} into a story that an AI writes live on @NeuronNetworkAI, every word chosen on chain.`;
