import type { Reply } from "../../conversation/reply.ts";
import { ExplorerLink } from "../explorer.tsx";
import { Icon } from "../Icon.tsx";
import { stepsOf } from "./facts.ts";
import type { Step } from "./facts.ts";

function Item({ title, words, seeTx }: Step) {
  return (
    <li>
      <span className="steps__dot">
        <span>
          <Icon name="check" />
        </span>
      </span>
      <span className="steps__text">
        <b>{title}</b>
        <span>
          {words}
          {seeTx !== null && (
            <>
              {" "}
              <ExplorerLink hash={`tx/${seeTx}`} text="See it" />
            </>
          )}
        </span>
      </span>
    </li>
  );
}

export function Steps({ reply, name }: { readonly reply: Reply; readonly name: string }) {
  return (
    <ol className="steps">
      {stepsOf(reply, name).map((step) => (
        <Item key={step.title} {...step} />
      ))}
    </ol>
  );
}
