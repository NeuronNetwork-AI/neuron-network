import { asciiAt, viewOf } from "../bytes/encodings.ts";
import { sessionHeader } from "../decode/llmSessionAccount.ts";
import { parseHeads } from "../rpc/parseAccount.ts";
import { HEAD_SLICE, loadVocab, UnreadableModel } from "./loadVocab.ts";
import type { VocabSource } from "./loadVocab.ts";
import { decodeUtf8, tokenBytes } from "./tokensText.ts";

export type StoryText = { readonly prompt: string; readonly text: string };

export type StoryHeads = { readonly session: Uint8Array; readonly model?: Uint8Array | undefined };

const LONGEST_STORY = 1 << 20;

const align8 = (length: number) => Math.ceil(length / 8) * 8;

async function fetchHeads(source: VocabSource, session: string, model: string) {
  const result = await source.rpc.call("getMultipleAccounts", [[session, model], HEAD_SLICE]);
  const [sessionHead, modelHead] = parseHeads(result) ?? [];
  if (!sessionHead || !modelHead) throw new UnreadableModel();
  return { session: sessionHead, model: modelHead };
}

async function sessionTokens(source: VocabSource, session: string, dim: number, count: number) {
  const slice = { offset: 32 + align8(96 + dim * 4), length: count * 2 };
  const request = [session, { encoding: "base64", dataSlice: slice }];
  const account = parseHeads({ value: [await accountOf(source, request)] })?.[0];
  if (!account || account.length < count * 2) throw new UnreadableModel();
  const view = viewOf(account);
  return Array.from({ length: count }, (_, i) => view.getUint16(i * 2, true));
}

async function accountOf({ rpc }: VocabSource, request: readonly unknown[]): Promise<unknown> {
  const result = await rpc.call("getAccountInfo", request);
  return typeof result === "object" && result !== null && "value" in result ? result.value : null;
}

export function isSessionHead(head: Uint8Array): boolean {
  return head.length >= 64 && asciiAt(head, 32, 36) === "NSS1";
}

export async function storyText(
  source: VocabSource,
  session: string,
  model: string,
  given?: StoryHeads,
): Promise<StoryText> {
  const heads = given ?? (await fetchHeads(source, session, model));
  const vocab = await loadVocab(source, model, heads.model);
  if (heads.session.length < 84) throw new UnreadableModel();
  const { total, promptLength } = sessionHeader(heads.session);
  if (total > LONGEST_STORY || promptLength > total) throw new UnreadableModel();
  const tokens = await sessionTokens(source, session, vocab.config.dim, total);
  const pieces = tokenBytes(tokens, vocab);
  return {
    prompt: decodeUtf8(pieces.slice(0, promptLength).flat()),
    text: decodeUtf8(pieces.slice(promptLength).flat()),
  };
}
