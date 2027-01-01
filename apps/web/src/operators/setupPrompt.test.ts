import { expect, test } from "vite-plus/test";
import { setupPrompt } from "./setupPrompt.ts";
import type { Choice } from "./setupPrompt.ts";

const WRITES = " write --for https://neuronnetwork.dev";
const FOLLOWS = " follow --from https://neuronnetwork.dev --chain-id 1 --accept-upgrades";

function choosing(changes: Partial<Choice> = {}): string {
  return setupPrompt({
    write: true,
    check: false,
    computer: "linux",
    background: false,
    ...changes,
  });
}

test.for([
  ["windows", "Set up this Windows PC ", "Use PowerShell.", "windows-x86_64.zip", "Task Scheduler"],
  ["mac", "Set up this Mac ", "Use the Terminal app.", "macos-arm64.tar.gz", "launchd"],
  ["linux", "Set up this Linux machine ", "Use a terminal.", "linux-x86_64.tar.gz", "systemd"],
] as const)("the setup for %s is its own", ([computer, opening, shell, archive, background]) => {
  const text = choosing({ computer, background: true });

  expect(text.startsWith(opening)).toBe(true);
  expect(text).toContain(shell);
  expect(text).toContain(archive);
  expect(text).toContain(background);
  expect(text).not.toMatch(/Leave (it|both commands) running/);
});

test("the download comes before building from the code", () => {
  const text = choosing();

  expect(text.indexOf("releases/latest")).toBeGreaterThan(-1);
  expect(text.indexOf("cargo build")).toBeGreaterThan(text.indexOf("releases/latest"));
});

test("writing alone asks for the card and a wallet link, and doesn't check the chain", () => {
  const text = choosing();

  expect(text).toContain(WRITES);
  expect(text).toContain("libvulkan1");
  expect(text).toContain("neuron-node link");
  expect(text).not.toContain(FOLLOWS);
  expect(text).toContain("Leave it running in its window.");
});

test("writing starts only once the machine is tested and the owner has chosen from what it can run", () => {
  const text = choosing();
  const [test, list, start] = [
    text.indexOf(" models --for https://neuronnetwork.dev --data-dir ~/neuron-operator\n"),
    text.indexOf(" --job write"),
    text.indexOf(
      " write --for https://neuronnetwork.dev --data-dir ~/neuron-operator --models ADDRESSES",
    ),
  ];

  expect(test).toBeGreaterThan(0);
  expect(list).toBeGreaterThan(test);
  expect(start).toBeGreaterThan(list);
  expect(text).toContain("ask me which ones to use");
});

test("checking lists the models the machine can check, and starts with the ones chosen", () => {
  const text = choosing({ write: false, check: true });
  const [list, start] = [
    text.indexOf(" --data-dir ~/neuron-chain --job check"),
    text.indexOf(" --data-dir ~/neuron-chain --models ADDRESSES"),
  ];

  expect(list).toBeGreaterThan(0);
  expect(start).toBeGreaterThan(list);
  expect(text).toContain("the ones the chain started with");
  expect(text).toContain("takes their answers as they were recorded");
  expect(text).toContain("The models are given at each start");
});

test("both jobs choose from the models the machine can run for both", () => {
  expect(choosing({ check: true })).toContain(" --job both");
});

test("private questions come up only when the test says the machine is sealed", () => {
  const text = choosing();

  expect(text).toContain("whether it is sealed");
  expect(text).toContain("Only if the test said this Linux machine is sealed");
  expect(text).toContain("don't bring up private questions otherwise");
});

test("checking alone asks for no card, keeps its own key and links a wallet", () => {
  const text = choosing({ write: false, check: true });

  expect(text).toContain(FOLLOWS);
  expect(text).not.toContain(WRITES);
  expect(text).not.toContain("libvulkan1");
  expect(text).not.toContain(" --key ");
  expect(text.indexOf("neuron-node link")).toBeGreaterThan(text.indexOf(FOLLOWS));
  expect(text).toContain("until it is linked the Operators page marks it as not linked");
});

test("both jobs check the chain with the key made for writing, so they are one machine with one link", () => {
  const text = choosing({ check: true });

  expect(text).toContain(
    " --data-dir ~/neuron-chain --key ~/neuron-operator/operator-key.json --models ADDRESSES",
  );
  expect(text.split("neuron-node link")).toHaveLength(2);
});

test("both jobs keep their copies in different folders, in two windows", () => {
  const text = choosing({ check: true });

  expect(text).toContain("--data-dir ~/neuron-operator");
  expect(text).toContain("--data-dir ~/neuron-chain");
  expect(text).toContain("Leave both commands running in their own windows.");
});
