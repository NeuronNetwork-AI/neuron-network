import { sessionHeader } from "../decode/llmSessionAccount.ts";
import { isSessionHead, storyText } from "../story/storyText.ts";
import type { Reading } from "../reading.ts";
import type { CastMember } from "./parseInfo.ts";

export type NowWriting = {
  readonly member: CastMember;
  readonly written: number;
  readonly text: string;
};

function quotedPart(answer: string): string {
  const open = answer.indexOf('"');
  return open < 0 ? "" : (answer.slice(open + 1).split('"')[0] ?? "");
}

export function lineSoFar(written: string, member: string, shared: boolean): string {
  const isNarrator = member === "narrator";
  const text = shared && !isNarrator ? quotedPart(written) : written;
  const end = isNarrator ? text.indexOf("\n") : text.search(/["\n]/);
  return end >= 0 ? text.slice(0, end) : text;
}

async function textSoFar(reading: Reading, session: string, head: Uint8Array): Promise<string> {
  const { rpc, chain, caches } = reading;
  const source = { rpc, vocabs: caches.vocabs };
  try {
    return (await storyText(source, session, chain?.model ?? "", { session: head })).text;
  } catch {
    return "";
  }
}

export async function nowWriting(
  reading: Reading,
  heads: readonly (Uint8Array | null)[],
  index: number,
): Promise<NowWriting | null> {
  const head = heads[index];
  const member = reading.chain?.cast[index];
  if (!head || !member?.session || !isSessionHead(head) || head.length < 84) return null;
  const { total, promptLength } = sessionHeader(head);
  if (total < promptLength) return null;
  const written = await textSoFar(reading, member.session, head);
  const text = lineSoFar(written, member.id, Boolean(reading.chain?.shared));
  return { member, written: total - promptLength, text };
}
