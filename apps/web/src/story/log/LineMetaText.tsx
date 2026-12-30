import type { LineMeta } from "../state/logEntries.ts";
import { metaParts } from "./lineMetaParts.ts";

export function LineMetaText({ meta }: { readonly meta: LineMeta }) {
  const { lead, block, transactions, session } = metaParts(meta);
  if (!meta.isLinked) {
    return <span className="l__meta">{`${lead}${block.text}${transactions}${session.text}`}</span>;
  }
  return (
    <span className="l__meta">
      {lead}
      <a href={block.href}>{block.text}</a>
      {transactions}
      <a href={session.href}>{session.text}</a>
    </span>
  );
}
