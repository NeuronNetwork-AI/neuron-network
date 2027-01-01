import { Command } from "./Command.tsx";
import { REPOSITORY } from "../chrome/links.ts";
import { RELEASES } from "./links.ts";
import { RunCommands } from "./RunCommands.tsx";
import type { ModelPick } from "./useModelPick.ts";

const UNPACK = String.raw`Get-FileHash .\neuron-node-*-windows-x86_64.zip
Expand-Archive .\neuron-node-*-windows-x86_64.zip`;
const BUILD = String.raw`git clone https://github.com/NeuronNetwork-AI/neuron-network.git
cd neuron-network\apps\chain
cargo build --release --locked -p neuron-node --features gpu`;
const WRITE = String.raw`.\neuron-node.exe write --for https://neuronnetwork.dev --data-dir "$HOME\neuron-operator"`;
const FOLLOW = String.raw`.\neuron-node.exe follow --from https://neuronnetwork.dev --chain-id 1 --accept-upgrades --data-dir "$HOME\neuron-chain"`;

const WRITE_KEY = String.raw`"$HOME\neuron-operator\operator-key.json"`;

function GetTheProgram() {
  return (
    <>
      <h3>Get the program</h3>
      <p>
        Download the file ending in <code>windows-x86_64.zip</code> from the{" "}
        <a href={RELEASES}>releases page</a>, with its <code>.sha256</code> file. In PowerShell,
        compare the hash with the one in that file, then unpack it. Windows warns you the first
        time, because the download is unsigned.
      </p>
      <Command text={UNPACK} />
      <p>
        Or build it from the <a href={REPOSITORY}>code on GitHub</a>, with Git, Rust installed with
        the GNU setup (<code>rustup-init.exe --default-host x86_64-pc-windows-gnu</code>) and
        MinGW-w64&apos;s <code>mingw64\bin</code> on PATH. The program is then{" "}
        <code>apps\chain\target\release\neuron-node.exe</code>.
      </p>
      <Command text={BUILD} />
    </>
  );
}

export function WindowsSteps({ pick }: { readonly pick: ModelPick }) {
  return (
    <div className="os" data-os="windows">
      <GetTheProgram />
      <RunCommands pick={pick} write={WRITE} follow={FOLLOW} writeKey={WRITE_KEY}>
        <p>
          With your card&apos;s current driver. Leave the window open. It prints your PC&apos;s
          address on its first start.
        </p>
      </RunCommands>
    </div>
  );
}
