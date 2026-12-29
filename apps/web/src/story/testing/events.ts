export const MODEL = {
  name: "Model X",
  sha256: "ab".repeat(32),
  bytes: 2_000_000,
  program: "Prog",
};

const member = (id: string, name: string) => ({
  id,
  name,
  handle: id,
  color: "amber",
  persona: `${name} likes kites.`,
  traits: ["kites"],
  session: "Session",
  lines: 0,
  tokens: 0,
});

export const CAST = [member("lily", "Lily"), member("narrator", "Narrator")];

export const hello = (changes: object = {}) => ({
  type: "hello",
  run: "r1",
  chain: 3,
  model: MODEL,
  cast: CAST,
  ...changes,
});

export const turn = (n: number, changes: object = {}) => ({
  type: "turn",
  n,
  who: "lily",
  kind: "speech",
  ...changes,
});

export const end = (n: number, line: string, changes: object = {}) => ({
  type: "end",
  n,
  who: "lily",
  line,
  slots: [10, 11],
  stepTxs: 2,
  tokens: 5,
  session: "Session",
  ...changes,
});

export const GUEST_RULES = {
  nameMin: 2,
  nameMax: 12,
  traits: ["kind", "shy"],
  types: ["girl", "cat"],
  loves: ["the moon", "kites"],
};
