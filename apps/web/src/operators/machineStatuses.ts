export const STATUS_MEANINGS: Readonly<Record<string, string>> = {
  "waiting for its card check":
    "Linked. The machine has not asked to join yet: it does that after its cards pass their check. Start it.",
  "waiting for the gate": "The machine asked to join, and its wallet doesn't pass the gate yet.",
  trial:
    "Working on a trial: a quarter of a full share of requests until it has 100 correct answers.",
  working: "Working, with a full share of requests.",
  "paused by the gate":
    "Paused: its wallet doesn't pass the gate now. It gets no new work, and what it held went to other machines. It carries on by itself when the wallet passes.",
  out: "Out: three wrong answers. The others of this wallet carry on.",
  blocked:
    "Blocked: three machines of this wallet were taken out, so none of them gets work and it can't link new ones until the team lets it lend again.",
  removed: "Taken off the list by the team. It is not let in again by itself.",
};
