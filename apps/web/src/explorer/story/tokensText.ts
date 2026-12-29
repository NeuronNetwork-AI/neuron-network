import type { Instruction } from "../decode/instructionShape.ts";
import type { Vocab, Vocabs } from "./loadVocab.ts";

const SPACE = 32;

export function tokenBytes(tokens: readonly number[], { config, pieces }: Vocab): number[][] {
  let previous: number | undefined;
  return tokens.map((token) => {
    const piece = token === config.bos ? undefined : pieces[token];
    const afterStart = previous === config.bos && piece?.[0] === SPACE;
    previous = token;
    return piece ? [...piece.subarray(afterStart ? 1 : 0)] : [];
  });
}

export function decodeUtf8(bytes: readonly number[]): string {
  return new TextDecoder().decode(Uint8Array.from(bytes));
}

export function tokensText(tokens: readonly number[], vocab: Vocab): string {
  return decodeUtf8(tokenBytes(tokens, vocab).flat());
}

export function promptText(
  instruction: Instruction | undefined,
  vocabs: Vocabs,
  laneModel: string | undefined,
): string | null {
  if (!instruction?.prompt) return null;
  const model = instruction.lane ? laneModel : instruction.accounts[1]?.key;
  const vocab = vocabs.get(model ?? "");
  return vocab ? tokensText(instruction.prompt, vocab) : null;
}
