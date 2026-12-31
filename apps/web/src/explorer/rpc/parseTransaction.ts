import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { parseMessage } from "./parseMessage.ts";
import type { Message, RawInstruction } from "./parseMessage.ts";
import { parseMeta } from "./parseMeta.ts";
import type { Meta } from "./parseMeta.ts";
import { allRead, listOrNone, naturalOr, parseText } from "./shapes.ts";

export type Transaction = {
  readonly slot: number | undefined;
  readonly blockTime: number | undefined;
  readonly version: string;
  readonly meta: Meta;
  readonly message: Message;
  readonly signatures: readonly string[];
};

function versionName(version: unknown): string | null {
  if (version === undefined || version === "legacy") return "legacy";
  return isCount(version) || isText(version) ? `v${version}` : null;
}

function indexesExist(message: Message, meta: Meta): boolean {
  const keys = message.accountKeys.length + meta.loadedWritable.length + meta.loadedReadonly.length;
  const all: RawInstruction[] = [
    ...message.instructions,
    ...meta.inner.flatMap((group) => group.instructions),
  ];
  return all.every(({ programIdIndex, accounts }) =>
    [programIdIndex, ...accounts].every((index) => index < keys),
  );
}

export function parseTransaction(result: unknown): Transaction | null {
  if (!isRecord(result) || !isRecord(result["transaction"])) return null;
  const shape = {
    slot: naturalOr(result["slot"], undefined),
    blockTime: naturalOr(result["blockTime"], undefined),
    version: versionName(result["version"]),
    meta: parseMeta(result["meta"]),
    message: parseMessage(result["transaction"]["message"]),
    signatures: listOrNone(result["transaction"]["signatures"], parseText),
  };
  if (!allRead(shape)) return null;
  return indexesExist(shape.message, shape.meta) ? shape : null;
}
