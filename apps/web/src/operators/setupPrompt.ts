import { REPOSITORY } from "../chrome/links.ts";
import type { Computer, ComputerSetup } from "./computers.ts";
import { LINUX } from "./linuxSetup.ts";
import { MAC } from "./macSetup.ts";
import { WINDOWS } from "./windowsSetup.ts";

const SITE = "https://neuronnetwork.dev";
const SETUPS: Readonly<Record<Computer, ComputerSetup>> = {
  windows: WINDOWS,
  mac: MAC,
  linux: LINUX,
};

export type Choice = {
  readonly write: boolean;
  readonly check: boolean;
  readonly computer: Computer;
  readonly background: boolean;
};

function jobsOf({ write, check }: Choice): string {
  if (write && check) {
    return "write Neuron Network's answers on its graphics card, and keep a copy of the chain and check it";
  }
  if (write) return "write Neuron Network's answers on its graphics card";
  return "keep a copy of Neuron Network's chain and check it";
}

function downloadSteps(pc: ComputerSetup): string[] {
  const build = pc.build.map((step) => `   - ${step}`).join("\n");
  return [
    `Get the program. Open ${REPOSITORY}/releases/latest and download the file whose name ends in \`${pc.archive}\`, with its \`.sha256\` file beside it. Check it: ${pc.check}. Stop and tell me if they differ. Unpack it with ${pc.unpack}, and work in the folder it makes.`,
    `If that page has no such download, build the program from the code instead:\n${build}\n   - \`git clone ${REPOSITORY}.git\`, then in \`neuron-network/apps/chain\`: \`cargo build --release --locked -p neuron-node --features gpu\`. The first build takes a while. The program is then \`${pc.built}\`; use it wherever the steps below say \`${pc.program}\`.`,
  ];
}

function writeSteps(pc: ComputerSetup): string[] {
  return [
    `For writing answers it needs ${pc.card}. Check that the card is there before going on.`,
    `List the models it can write with:\n   ${pc.program} write --for ${SITE} --data-dir ${pc.writeDir} --list-models\n   It prints each one's address, the size of its download and whether it fits this ${pc.noun}. Show me the list and ask me which ones to host. It downloads those and no others.`,
    `Start it writing answers, with the addresses I chose after --models, separated by commas:\n   ${pc.program} write --for ${SITE} --data-dir ${pc.writeDir} --models ADDRESSES\n   On its first start it prints "made this operator's key: " followed by the machine's address, then checks the card. Give me that address and the name of the card it loaded on. If the card check fails, show me what it printed.`,
    `Link the machine to my wallet: I connect my wallet on ${SITE}/operators/, enter the address under "Your machines" and approve the message. The page then gives me a \`neuron-node link\` command. Run it here within five minutes, with \`${pc.program}\` and the same --data-dir. Once my wallet passes the network's NEURON check, the machine is let in by itself and starts writing.`,
  ];
}

function checkSteps(pc: ComputerSetup): string[] {
  return [
    `Start it checking the chain:\n   ${pc.program} follow --from ${SITE} --chain-id 1 --accept-upgrades --data-dir ${pc.checkDir}\n   The first start downloads the chain's files, a few hundred megabytes, and checks each one. It then runs every new block again and sends one signed report a day. It shows up on ${SITE}/operators/ as Pending after its first report, and as a listed node within two days.`,
  ];
}

function lastStep({ write, check, background }: Choice, pc: ComputerSetup): string {
  if (background) return pc.background;
  const both = write && check;
  return `Leave ${both ? "both commands" : "it"} running in ${both ? "their own windows" : "its window"}. Ctrl-C stops it, and started again with the same command it carries on.`;
}

function goodToKnow({ write }: Choice): string {
  return [
    "It needs no open port and no account. Its key is kept in its --data-dir, signs its work, and holds no funds.",
    ...(write
      ? [
          "Every answer it writes is read again on another machine before a block holds it. Three wrong answers take it out.",
        ]
      : []),
    "Nothing is paid for this yet.",
  ].join(" ");
}

export function setupPrompt(choice: Choice): string {
  const pc = SETUPS[choice.computer];
  const steps = [
    ...downloadSteps(pc),
    ...(choice.write ? writeSteps(pc) : []),
    ...(choice.check ? checkSteps(pc) : []),
    lastStep(choice, pc),
  ];
  const numbered = steps.map((step, index) => `${index + 1}. ${step}`).join("\n");
  return `Set up this ${pc.noun} to ${jobsOf(choice)}. ${pc.shell} Ask me before you install or change anything other than what these steps name.\n\n${numbered}\n\nGood to know: ${goodToKnow(choice)}`;
}
