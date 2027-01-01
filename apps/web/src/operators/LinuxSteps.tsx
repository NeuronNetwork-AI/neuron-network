import { Command } from "./Command.tsx";
import { REPOSITORY } from "../chrome/links.ts";
import { OPERATOR_PACKAGE, RELEASES } from "./links.ts";
import { RunCommands } from "./RunCommands.tsx";
import type { ModelPick } from "./useModelPick.ts";

const UNPACK = `sha256sum --check neuron-node-*-linux-x86_64.tar.gz.sha256
tar -xzf neuron-node-*-linux-x86_64.tar.gz`;
const BUILD = `git clone https://github.com/NeuronNetwork-AI/neuron-network.git
cd neuron-network/apps/chain
cargo build --release --locked -p neuron-node --features gpu`;
const WRITE = "./neuron-node write --for https://neuronnetwork.dev --data-dir ~/neuron-operator";
const FOLLOW =
  "./neuron-node follow --from https://neuronnetwork.dev --chain-id 1 --accept-upgrades --data-dir ~/neuron-chain";

const WRITE_KEY = "~/neuron-operator/operator-key.json";

function GetTheProgram() {
  return (
    <>
      <h3>Get the program</h3>
      <p>
        Download the file ending in <code>linux-x86_64.tar.gz</code> from the{" "}
        <a href={RELEASES}>releases page</a>, with its <code>.sha256</code> file, then check it and
        unpack it. Writing answers also needs the Vulkan loader (<code>libvulkan1</code> on Debian
        and Ubuntu; an AMD card also needs <code>mesa-vulkan-drivers</code>).
      </p>
      <Command text={UNPACK} />
      <p>
        Or build it from the <a href={REPOSITORY}>code on GitHub</a>, with Git, a C compiler, clang
        and Rust. The program is then <code>apps/chain/target/release/neuron-node</code>.
      </p>
      <Command text={BUILD} />
    </>
  );
}

export function LinuxSteps({ pick }: { readonly pick: ModelPick }) {
  return (
    <div className="os" data-os="linux">
      <GetTheProgram />
      <RunCommands pick={pick} write={WRITE} follow={FOLLOW} writeKey={WRITE_KEY}>
        <p>
          It prints your machine&apos;s address on its first start. With Docker instead, see{" "}
          <a href={OPERATOR_PACKAGE}>the operator package</a>.
        </p>
      </RunCommands>
    </div>
  );
}
