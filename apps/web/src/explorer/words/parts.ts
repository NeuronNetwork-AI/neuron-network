import { num, shortened } from "../format/numbers.ts";
import type { Directory } from "../programs/labels.ts";

export type Part =
  | { readonly kind: "text" | "said"; readonly text: string; readonly muted: boolean }
  | { readonly kind: "code" | "mono"; readonly text: string }
  | { readonly kind: "address"; readonly address: string; readonly text: string }
  | { readonly kind: "block"; readonly slot: number; readonly text: string }
  | { readonly kind: "transaction"; readonly signature: string; readonly text: string };

export type Sentence = readonly Part[];

export const plain = (text: string): Part => ({ kind: "text", text, muted: false });
export const muted = (text: string): Part => ({ kind: "text", text, muted: true });
export const said = (text: string, isMuted = false): Part => ({
  kind: "said",
  text,
  muted: isMuted,
});
export const code = (text: string): Part => ({ kind: "code", text });
export const mono = (text: string): Part => ({ kind: "mono", text });

export function quote(words: string, max = 90): Part[] {
  const line = words.replace(/\s+/g, " ").trim();
  if (!line) return [];
  return [said(`“${line.length > max ? `${line.slice(0, max)}…` : line}”`)];
}

export const blockPart = (slot: number): Part => ({ kind: "block", slot, text: num(slot) });

export function transactionPart(signature: string, kept = 6): Part {
  return { kind: "transaction", signature, text: shortened(signature, kept) };
}

export function addressPart(address: string, directory: Directory, inSentence = false): Part {
  if (!address) return plain("—");
  const label = directory.label(address);
  const inText = inSentence ? label?.replace(/^The /, "the ") : label;
  return { kind: "address", address, text: inText || shortened(address) };
}

export function textOf(sentence: Sentence): string {
  return sentence.map((part) => part.text).join("");
}

export function joined(sentences: readonly Sentence[], between: string): Part[] {
  return sentences.flatMap((sentence, i) => (i ? [plain(between), ...sentence] : [...sentence]));
}
