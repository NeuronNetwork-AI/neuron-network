import { CONTRACT_ADDRESS } from "../../chrome/contractAddress.ts";
import { CopyButton } from "../../chrome/CopyButton.tsx";
import { X_ACCOUNT } from "../../chrome/links.ts";
import { Heading } from "../frame/Heading.tsx";
import { OFFICIAL } from "./sections.ts";

export function OfficialLinks() {
  return (
    <section className="ab__sec" aria-labelledby={OFFICIAL.id}>
      <Heading section={OFFICIAL} />
      <dl className="ab__ids ab__ids--official">
        <div>
          <dt>Website</dt>
          <dd>
            <a href="https://neuronnetwork.dev/">neuronnetwork.dev</a>
          </dd>
        </div>
        <div>
          <dt>X</dt>
          <dd>
            <a href={X_ACCOUNT} rel="me noopener">
              @NeuronNetworkAI
            </a>
          </dd>
        </div>
        <div>
          <dt>NEURON token</dt>
          <dd className="ab__ca">
            <code>{CONTRACT_ADDRESS}</code> <CopyButton text={CONTRACT_ADDRESS} />
          </dd>
        </div>
        <div>
          <dt>Code</dt>
          <dd>
            Public under the Apache License 2.0. The link is in the{" "}
            <a href="/docs/quickstart.html">Quickstart</a>.
          </dd>
        </div>
      </dl>
      <p className="ab__note">
        NEURON is our token on Solana, and the address above is its contract address. We have no
        other. Other coins use the name Neuron Network or the ticker NEURON, among them an older
        coin at <code>ri2LpBrRBXxXAPrU97fD5mmaaGNb72fy5qaLmUnpump</code>. They have nothing to do
        with us, so check the whole address, never the name alone.
      </p>
    </section>
  );
}
