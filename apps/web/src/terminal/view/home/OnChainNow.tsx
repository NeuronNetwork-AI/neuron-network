import type { Desk } from "../../desk/Desk.ts";
import { BlocksCard } from "./BlocksCard.tsx";
import { ModelsCard } from "./ModelsCard.tsx";
import { StoryCard } from "./StoryCard.tsx";

export function OnChainNow({ desk }: { readonly desk: Desk }) {
  return (
    <section className="now" aria-labelledby="now-h">
      <h2 className="label" id="now-h">
        On the chain now
      </h2>
      <div className="now__grid">
        <StoryCard desk={desk} />
        <ModelsCard desk={desk} />
        <BlocksCard desk={desk} />
      </div>
    </section>
  );
}
