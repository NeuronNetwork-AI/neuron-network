import type { Part, Sentence } from "../words/parts.ts";
import { AddressAnchor, BlockAnchor, TxAnchor } from "./links.tsx";

function Word({ part }: { readonly part: Part }) {
  switch (part.kind) {
    case "text":
      return part.muted ? <span className="muted">{part.text}</span> : part.text;
    case "said":
      return <span className={part.muted ? "said muted" : "said"}>{part.text}</span>;
    case "code":
      return <code>{part.text}</code>;
    case "mono":
      return <span className="mono">{part.text}</span>;
    case "address":
      return <AddressAnchor address={part.address} text={part.text} />;
    case "block":
      return <BlockAnchor slot={part.slot} text={part.text} />;
    case "transaction":
      return <TxAnchor signature={part.signature} text={part.text} />;
  }
}

export function Words({ parts }: { readonly parts: Sentence }) {
  return parts.map((part, i) => <Word key={i} part={part} />);
}
