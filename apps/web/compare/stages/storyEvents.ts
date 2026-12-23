export const ADDRESS = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";
export const OTHER = "9aBcBBBBBBBBBBBBBBBBBBBBBBBBBBBB7xYz";
const SESSION = "SessionAAAAAAAAAAAAAAAAAAAAAAAAAzzzz";

const MODEL = {
  name: "smollm2-360m-instruct",
  sha256: "ab".repeat(32),
  bytes: 365_666_711,
  parts: ["one", "two"],
  program: "8tRyZZhrX5eo8RG8jUaGJQeH9ki652wjV5LAVi6NBKbG",
  shared: true,
  genesis: true,
};

function member(id: string, color: string, traits: readonly string[]) {
  const handle = id === "narrator" ? "story" : id;
  const name = `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
  const persona = id === "narrator" ? null : `${name} was curious and loved the stars.`;
  return { id, name, handle, color, persona, traits, session: SESSION, lines: 2, tokens: 1234 };
}

export const CAST = [
  member("lily", "amber", ["kites", "the moon"]),
  member("ben", "cyan", []),
  member("max", "pink", ["snow"]),
  member("narrator", "dim", []),
];

export const GUESTS = {
  nameMin: 2,
  nameMax: 12,
  traits: ["kind", "shy"],
  types: ["girl", "cat"],
  loves: ["the moon", "kites"],
  waiting: 0,
};

export const ASKS = { max: 100, waiting: 0 };

export const hello = (changes: object = {}) => ({
  type: "hello",
  run: "r1",
  chain: 3,
  model: MODEL,
  cast: CAST,
  readers: [],
  ...changes,
});

export const turn = (n: number, who = "lily", changes: object = {}) => ({
  type: "turn",
  n,
  who,
  kind: who === "narrator" ? "narration" : "speech",
  ...changes,
});

export const end = (n: number, who = "lily", changes: object = {}) => ({
  type: "end",
  n,
  who,
  line: `Line number ${n}: the lantern is still warm, and nobody will say who lit it.`,
  slots: [1000 + n, 1002 + n],
  stepTxs: 4,
  tokens: 17,
  session: SESSION,
  promptTx: "PromptTx",
  ...changes,
});

const spoken = (n: number) => {
  const who = ["narrator", "lily", "ben", "max"][n % 4] ?? "lily";
  return [turn(n, who), end(n, who)];
};

export const story = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => spoken(first + index)).flat();

export const CHAPTER = { type: "chapter", chapter: 2, opening: "One snowy morning," };

const reader = (name: string, wallet: string, changes: object = {}) => ({
  name,
  about: "a shy cat who loves the moon",
  by: "Sam",
  wallet,
  lines: 1,
  playing: true,
  ...changes,
});

export const READERS = [
  reader("Pip", "4tRr4444444444444444444444444444aaaa", { playing: false, by: null }),
  reader("Mia", ADDRESS),
  reader("Zed", OTHER, { arriving: true, lines: 0 }),
];

export const MIA = { name: "Mia", about: "a shy cat who loves the moon", wallet: OTHER, by: "Sam" };
