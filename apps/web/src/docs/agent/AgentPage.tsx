import { DocsFrame } from "../frame/DocsFrame.tsx";
import { WhatItDoes } from "./WhatItDoes.tsx";
import { Enable } from "./Enable.tsx";
import { Configuration } from "./Configuration.tsx";
import { PrivateRpc } from "./PrivateRpc.tsx";
import { Behaviour } from "./Behaviour.tsx";
import { Files } from "./Files.tsx";
import { AGENT_SECTIONS } from "./sections.ts";

export function AgentPage() {
  return (
    <DocsFrame path="/docs/agent.html" sections={AGENT_SECTIONS} hasCodeBlocks>
      <p className="eyebrow">Build</p>
      <h1>Agent plugin</h1>
      <p className="lead">
        The Neuron plugin gives Neuron Agent assistants an on-chain allowance, a Pause button that
        stops every tool, and a verifiable receipt for every model call, tool call and payment.
      </p>
      <div className="callout">
        <p>
          <strong>Requires</strong> Neuron Agent, our renamed fork of OpenHermit, which ships the
          model events and the plugin loader.
        </p>
      </div>
      <WhatItDoes />
      <Enable />
      <Configuration />
      <PrivateRpc />
      <Behaviour />
      <Files />
    </DocsFrame>
  );
}
