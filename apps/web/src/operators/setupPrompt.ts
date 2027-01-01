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

function jobFlag({ write, check }: Choice): string {
  if (write && check) return "both";
  return write ? "write" : "check";
}

function whatChoosingDoes({ write, check }: Choice): string {
  const writes = "A machine that writes answers downloads the models chosen and no others.";
  const checks =
    "A machine that checks the chain downloads the models chosen and the ones the chain started with, and runs their answers again. For the others it keeps only a small outline and takes their answers as they were recorded.";
  if (write && check) return `${writes} ${checks}`;
  return write ? writes : checks;
}

function machineSteps(choice: Choice, pc: ComputerSetup): string[] {
  const models = `${pc.program} models --for ${SITE} --data-dir ${choice.write ? pc.writeDir : pc.checkDir}`;
  const card = `For writing answers it needs ${pc.card}. Check that the card is there before going on.`;
  return [
    ...(choice.write ? [card] : []),
    `Test this ${pc.noun}:\n   ${models}\n   It starts with what it found: each graphics card with its memory, the ${pc.noun}'s memory, and whether it is sealed. Then it shows each model on the network with what it needs here, and whether this ${pc.noun} can write answers with it and check the chain with it. Show me what it found.`,
    `List the models this ${pc.noun} can run for its job:\n   ${models} --job ${jobFlag(choice)}\n   It leaves out the ones that don't fit. Show me the list, with each model's name and the size of its download, and ask me which ones to use. ${whatChoosingDoes(choice)} Only if the test said this ${pc.noun} is sealed, tell me it can also take private questions with the models it marks for them, once they open; don't bring up private questions otherwise.`,
  ];
}

function writeSteps(pc: ComputerSetup): string[] {
  return [
    `Start it writing answers, with the addresses I chose after --models, separated by commas:\n   ${pc.program} write --for ${SITE} --data-dir ${pc.writeDir} --models ADDRESSES\n   On its first start it prints "made this operator's key: " followed by the machine's address. It downloads the models, checks each file against its fingerprint on the chain, then checks each card with questions whose right answers it knows. A card that fails the check is left out and the others go on, and if none passes it stops. Give me the address and the names of the cards it loaded on. If a card was left out, show me what it printed.`,
    linkStep(
      pc,
      "Once my wallet passes the network's NEURON check, the machine is let in by itself and starts writing. The Operators page then shows it with its job and its models.",
    ),
  ];
}

function linkStep(pc: ComputerSetup, after: string): string {
  return `Link the machine to my wallet: I connect my wallet on ${SITE}/operators/, enter the address under "Your machines" and approve the message. The page then gives me a \`neuron-node link\` command. Run it here within five minutes, with \`${pc.program}\` and the same --data-dir. ${after}`;
}

function checkSteps({ write }: Choice, pc: ComputerSetup): string[] {
  const key = write ? ` --key ${pc.writeKey}` : "";
  const sameKey = write
    ? " It uses the key the machine made for writing, so both jobs are one machine on the Operators page, and the link above covers both."
    : "";
  const start = `Start it checking the chain, with the addresses I chose after --models, separated by commas:\n   ${pc.program} follow --from ${SITE} --chain-id 1 --accept-upgrades --data-dir ${pc.checkDir}${key} --models ADDRESSES\n   The first start downloads the chain's files, a few hundred megabytes, and the models chosen, and checks each one. The models are given at each start: to change them, stop it and start it with new addresses. It then runs every new block again and sends one signed report a day. It shows up on ${SITE}/operators/ as Pending after its first report, and as a listed node within two days, with the models it checks.${sameKey}`;
  if (write) return [start];
  const link = linkStep(
    pc,
    'The address to enter is the one it printed after "made this operator\'s key: " on its first start. It checks the chain either way, and until it is linked the Operators page marks it as not linked.',
  );
  return [start, link];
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
    ...machineSteps(choice, pc),
    ...(choice.write ? writeSteps(pc) : []),
    ...(choice.check ? checkSteps(choice, pc) : []),
    lastStep(choice, pc),
  ];
  const numbered = steps.map((step, index) => `${index + 1}. ${step}`).join("\n");
  return `Set up this ${pc.noun} to ${jobsOf(choice)}. ${pc.shell} Ask me before you install or change anything other than what these steps name.\n\n${numbered}\n\nGood to know: ${goodToKnow(choice)}`;
}
