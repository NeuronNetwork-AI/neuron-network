import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { NETWORK_CONFIG, REGISTER_PLUGIN } from "./samples.ts";
import { ENABLE } from "./sections.ts";

export function Enable() {
  return (
    <>
      <Heading section={ENABLE} />
      <ol>
        <li>
          Build the plugin: <code>npm run build:plugin</code>.
        </li>
        <li>
          For each assistant, the owner creates its allowance and receipt log with{" "}
          <code>agent_id = sha256(&quot;neuron:&quot; + &lt;agent id&gt;)</code>, sets the session
          key as <code>agent</code> and <code>authority</code>, and funds the vault with USDC.
        </li>
        <li>
          Write <code>~/.neuron/network.json</code>, or point <code>NEURON_NETWORK_CONFIG</code> at
          a file.
        </li>
        <li>
          Register the plugin and restart the gateway. Point at the <strong>entry file</strong>,
          because Node&apos;s ESM loader can&apos;t import a directory by path.
        </li>
      </ol>
      <CodeBlock code={NETWORK_CONFIG} />
      <CodeBlock code={REGISTER_PLUGIN} />
      <p>
        If you already use the plugin from <code>plugins/agent/</code>, build it again after you
        pull (<code>npm run build:plugin</code>) and register the new path.
      </p>
    </>
  );
}
