export const STATUS_MEANINGS: Readonly<Record<string, string>> = {
  "waiting for its card check":
    "This machine is linked but has not asked to join yet. Start it, and it will ask once its cards have passed their check.",
  "waiting for the gate": "This machine asked to join, but its wallet doesn't pass the gate yet.",
  "not checked yet":
    "What this machine's wallet holds hasn't been read yet, so the machine waits. It starts by itself once it has been.",
  trial:
    "This machine is on trial, and gets a quarter of a full share of requests until it has 100 correct answers.",
  working: "This machine is working, with a full share of requests.",
  "paused by the gate":
    "This machine is paused because its wallet doesn't pass the gate right now. Its unfinished work went to other machines, and it starts again automatically when the wallet passes.",
  out: "This machine was removed after three wrong answers. This wallet's other machines keep working.",
  blocked:
    "Three of this wallet's machines were removed, so none of its machines gets work and it can't link new ones until the team allows it again.",
  removed: "The team removed this machine, and it is not let back in automatically.",
  "checking the chain":
    "This machine checks the chain and sends its reports, linked to this wallet.",
};
