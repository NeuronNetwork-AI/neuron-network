import { isHome } from "../../conversation/conversation.ts";
import type { Desk } from "../../desk/Desk.ts";
import { Composer } from "../composer/Composer.tsx";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";
import { Ideas } from "./Ideas.tsx";

function Head() {
  return (
    <div className="home__head">
      <h2 className="home__h" id="home-h">
        <img src="/brand/neuron-mark.png" width="215" height="202" alt="" />
        What do you want to ask?
      </h2>
    </div>
  );
}

export function Home({ desk }: { readonly desk: Desk }) {
  const isShown = usePart(desk, (state) => isHome(state.conversation));
  return (
    <section className="home" aria-labelledby="home-h">
      <Head />
      <div className="home__slot">{isShown && <Composer desk={desk} />}</div>
      <p className="home__warn">
        <Icon name="globe" />
        {
          "A language model on Neuron Network writes the answer. What you type is written on the chain, where anyone can read it, so don't type anything private."
        }
      </p>
      <Ideas desk={desk} />
    </section>
  );
}
