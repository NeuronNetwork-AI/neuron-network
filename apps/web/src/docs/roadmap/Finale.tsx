import { GitHubMark } from "../../chrome/GitHubMark.tsx";
import { GITHUB, X_ACCOUNT } from "../../chrome/links.ts";
import type { Watcher } from "../../page/usePlace.ts";
import { FINALE } from "./sections.ts";

export function Finale({ watcher }: { readonly watcher: Watcher | undefined }) {
  return (
    <section className="rm__end" aria-labelledby={FINALE.id} ref={watcher}>
      <h2 id={FINALE.id}>{FINALE.title}</h2>
      <p>
        The goal is a large language model of our own, stored and run entirely on Neuron Network.
        People will be able to chat with it, developers will be able to build on it, and assistants
        will be able to use it to act for their owners. Every word it writes will be chosen on chain
        and can be checked on Solana, and private questions will work with it too.
      </p>
      <p className="rm__note">
        Neuron Network&apos;s main network is the only step with a target date. We post on X each
        time a step ships.
      </p>
      <div className="rm__cta">
        <a className="btn btn--primary" href={X_ACCOUNT} rel="me noopener">
          Follow @NeuronNetworkAI
          <span className="sr-only"> on X</span>
        </a>
        <a className="btn btn--secondary" href={GITHUB} rel="me noopener">
          <GitHubMark />
          See the code on GitHub
        </a>
      </div>
    </section>
  );
}
