export const ADDRESS = "7xKpQm4vVnQeZr2sYb8cWd3fHgJkLmNpRsTuVwXy3fQz";
const SESSION = "9fGhJkLmNpQrStUvWxYz123456789ABCDEFGHJKLmnop";
const PROMPT_TX =
  "4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAnGbLZ6Fc5iLvJkeR9X2y7JkPqRsTuVwXyZaBcDeFgHiJ";

export const FREE = { id: "smol", name: "SmolLM2", line: "A small model." };
export const SECOND = { id: "qwen", name: "Qwen", line: "A bigger model." };
export const HELD = {
  id: "big",
  name: "Qwen3 4B",
  line: "4 billion parameters.",
  holders: true,
  minUsd: 50,
  minFrom: "2099-03-04T09:30:00Z",
};

export const status = (...models: readonly object[]) => ({
  open: 1,
  textMax: 500,
  models: models.length > 0 ? models : [FREE, SECOND],
});

export const reply = (changes: object = {}) => ({
  reply: "A blockchain is a record that many computers keep together.",
  tokens: 1204,
  steps: 37,
  slots: [1200, 1234],
  ms: 8450,
  ended: "ended",
  session: SESSION,
  promptTx: PROMPT_TX,
  ...changes,
});

export const turn = (number: number, changes: object = {}) => ({
  turn: number,
  text: "What is a blockchain?",
  ...reply(changes),
});

export const hello = (changes: object = {}) => ({
  type: "hello",
  chat: "c1",
  textMax: 500,
  turns: [],
  now: null,
  ...changes,
});

export const now = (state: string, words = "", ahead = 0) =>
  hello({
    now: { turn: 1, text: "What is a blockchain?", reply: words, state, ahead, session: SESSION },
  });

export const RECENTS = JSON.stringify([
  {
    id: "old1",
    title: "Write a poem about the ocean, and make it a long one with many verses",
    model: "qwen",
    name: "Qwen",
    at: 2,
    turns: [turn(1, { reply: "The sea is wide.\nThe sea is deep." }), turn(2, { ended: "limit" })],
  },
  {
    id: "old2",
    title: "Tell me a bedtime story",
    model: "smol",
    name: "SmolLM2",
    at: 1,
    turns: [],
  },
]);

export const STORY = {
  turns: [
    {
      n: 1,
      who: "lily",
      name: "Lily",
      line: "Look at the lantern by the old bridge.",
      slots: [1, 8812],
    },
    { n: 2, who: "ben", name: "Ben", line: "I built it when I was small.", answerSlot: 8815 },
  ],
};
