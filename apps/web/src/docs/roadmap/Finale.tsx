import { X_ACCOUNT } from "../../chrome/links.ts";
import { FINALE } from "./sections.ts";

export function Finale() {
  return (
    <section className="rm__end card" aria-labelledby={FINALE.id}>
      <p className="hud">Where it ends up</p>
      <h2 id={FINALE.id}>{FINALE.title}</h2>
      <p>
        A large language model of our own, stored and run entirely on Neuron Network. People chat
        with it, developers build on it, and assistants use it to act. Every word it writes is
        chosen on chain and can be checked on Solana, and questions to it can stay private.
      </p>
      <p className="rm__note">
        Neuron Network&apos;s main network is the one step with a target date. Each step is posted
        on X when it ships.
      </p>
      <div className="rm__cta">
        <a className="btn btn--primary" href={X_ACCOUNT} rel="me noopener">
          Follow @NeuronNetworkAI <span aria-hidden="true">↗</span>
          <span className="sr-only"> on X</span>
        </a>
        <a className="btn btn--secondary" href="/story/">
          Watch the live story
        </a>
      </div>
    </section>
  );
}
