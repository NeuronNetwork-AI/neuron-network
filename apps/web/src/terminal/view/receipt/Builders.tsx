import type { Reply } from "../../conversation/reply.ts";
import { ExplorerLink } from "../explorer.tsx";
import { Icon } from "../Icon.tsx";
import { rowsOf } from "./facts.ts";
import type { Row } from "./facts.ts";

function Pair({ term, words, hash }: Row) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{hash === null ? words : <ExplorerLink hash={hash} text={words} />}</dd>
    </>
  );
}

export function Builders({ reply, name }: { readonly reply: Reply; readonly name: string }) {
  return (
    <details className="builders">
      <summary>
        For builders
        <Icon name="down" />
      </summary>
      <dl>
        {rowsOf(reply, name).map((row) => (
          <Pair key={row.term} {...row} />
        ))}
      </dl>
    </details>
  );
}
