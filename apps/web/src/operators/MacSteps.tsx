import { Command } from "./Command.tsx";
import { REPOSITORY } from "../chrome/links.ts";
import { RELEASES } from "./links.ts";
import { RunCommands } from "./RunCommands.tsx";
import type { ModelPick } from "./useModelPick.ts";

const UNPACK = `shasum -a 256 --check neuron-node-*-macos-arm64.tar.gz.sha256
tar -xzf neuron-node-*-macos-arm64.tar.gz`;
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
        Download the file ending in <code>macos-arm64.tar.gz</code> from the{" "}
        <a href={RELEASES}>releases page</a>, with its <code>.sha256</code> file. It is for Apple
        chips. In the Terminal app, check it and unpack it. macOS warns you the first time, because
        the download is unsigned.
      </p>
      <Command text={UNPACK} />
      <p>
        Or build it from the <a href={REPOSITORY}>code on GitHub</a>, with Apple&apos;s command line
        tools (<code>xcode-select --install</code>) and Rust. The program is then{" "}
        <code>apps/chain/target/release/neuron-node</code>.
      </p>
      <Command text={BUILD} />
    </>
  );
}

export function MacSteps({ pick }: { readonly pick: ModelPick }) {
  return (
    <div className="os" data-os="mac">
      <GetTheProgram />
      <RunCommands pick={pick} write={WRITE} follow={FOLLOW} writeKey={WRITE_KEY}>
        <p>Leave the window open. It prints your Mac&apos;s address on its first start.</p>
      </RunCommands>
    </div>
  );
}
