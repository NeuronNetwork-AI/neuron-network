import { expect, test } from "vite-plus/test";
import { LANE, LLM_DEVNET } from "./programs/labels.ts";
import { readAddress } from "./reads/address.ts";
import { readTransaction } from "./reads/transaction.ts";
import { describeContext } from "./reading.ts";
import { address, ascii, bytes, u16, u32, u64, u8 } from "./testing/bytes.ts";
import { accountMethods, modelData, sessionData } from "./testing/fakeAccounts.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { noPause, readingOf } from "./testing/reading.ts";
import { SIGNATURE, transaction } from "./testing/transactions.ts";
import type { FakeInstruction } from "./testing/transactions.ts";
import { textOf } from "./words/parts.ts";
import { laneStages, stepStages } from "./words/phaseStages.ts";
import type { PhaseTable } from "./words/phaseStages.ts";

const SESSION = address(41);
const MODEL = address(42);
const PIECES = ["user\n", "<s>", "Why?", "<|im_end|>"];

const info = (over: object = {}) => ({
  chain: 3,
  program: LLM_DEVNET,
  model: MODEL,
  cast: [{ id: "lily", name: "Lily", session: SESSION, lines: 2 }],
  turns: [
    { n: 4, who: "lily", name: "Lily", line: "Hi", slots: [5, 7], stepTxs: 3, session: SESSION },
  ],
  ...over,
});

const to = (data: Uint8Array): FakeInstruction => ({
  program: LLM_DEVNET,
  accounts: [SESSION, MODEL, address(43)],
  data,
});
const logs = (tokens: number, done: number) => [
  `Program ${LLM_DEVNET} invoke [1]`,
  ...(tokens ? ["Program log:  and so"] : []),
  `Program log: units 1 tokens ${tokens} pos 1 done ${done}`,
  `Program ${LLM_DEVNET} success`,
];
const sent = (data: Uint8Array, over = {}) => transaction({ instructions: [to(data)], ...over });
const stepped = (tokens: number, done: number) => sent(bytes(u8(4)), { logs: logs(tokens, done) });

const stepBlocks: Record<number, object[]> = {
  5: [sent(bytes(u8(8), u16(96), u16(0), u16(2), u16(3))), stepped(0, 0)],
  6: [stepped(2, 0), stepped(1, 0)],
  7: [stepped(0, 1), sent(bytes(u8(10), u32(12)))],
};

const blocksFrom =
  (blocks: Record<number, object[]>, answers: Record<number, object[]> = {}) =>
  ([slot]: [number]) => ({
    transactions: blocks[slot] ?? [],
    neuron: { laneRoot: "r", answers: answers[slot] ?? [] },
  });

function oldRows(view: Element) {
  const section = [...view.querySelectorAll(".ex-section")].find((each) =>
    each.querySelector("h2")?.textContent?.endsWith("latest line was written"),
  );
  return {
    rows: [...(section?.querySelectorAll("tbody tr") ?? [])].map((row) =>
      textsOf(row, "td").slice(0, 4),
    ),
    note: section?.querySelector(".fine")?.textContent,
  };
}

function newRows({ stages, note }: PhaseTable) {
  const blocks = (first: number, last: number) =>
    first === last ? `${first}` : `${first} to ${last}`;
  return {
    rows: stages.map((stage) => [
      stage.kind,
      `${stage.transactions}`,
      blocks(stage.firstSlot, stage.lastSlot),
      textOf(stage.what),
    ]),
    note,
  };
}

const sessionAccounts = accountMethods({
  [SESSION]: {
    owner: LLM_DEVNET,
    data: sessionData({ tokens: [1, 0, 2, 3], prompt: 4, done: 1, model: 42 }),
  },
  [MODEL]: { owner: LLM_DEVNET, data: modelData(PIECES) },
  [LLM_DEVNET]: { owner: address(90), data: bytes(u8(1)), executable: true },
});

test.each([
  ["a character's session", undefined],
  ["the shared story session", SESSION],
])("groups the latest line's transactions for %s as the old page does", async (_, shared) => {
  const methods = {
    ...sessionAccounts,
    getSlot: 30,
    getBlock: blocksFrom(stepBlocks),
    getSignaturesForAddress: [],
  };
  const script = { methods, info: info(shared ? { session: shared } : {}) };
  const old = oldRows(await openOldPage(script, `#/address/${shared ? LLM_DEVNET : SESSION}`));
  const reading = await readingOf(script);

  const report = await readAddress(reading, shared ? LLM_DEVNET : SESSION, noPause);

  if (report.kind !== "account" || report.latest?.phases.kind !== "steps") {
    throw new Error("the latest line was not read");
  }
  const { shared: isShared, promptOf } = describeContext(reading);
  expect(old.rows.length).toBeGreaterThan(3);
  expect(newRows(stepStages(report.latest.phases, isShared, promptOf))).toEqual(old);
});

const inConversation = (data: Uint8Array): FakeInstruction => ({
  program: LANE,
  accounts: [SESSION, address(43)],
  data,
});
const asked = transaction({
  instructions: [
    inConversation(bytes(u8(1), u32(0), u32(2), u32(3))),
    inConversation(bytes(u8(2), u32(50), u64(1))),
  ],
});
const answer = {
  conversation: SESSION,
  requestSlot: 5,
  tokens: [1, 2, 3],
  text: "Because.<|im_end|>",
  ended: "turn",
};
const laneScript = {
  info: info({ lane: true, session: SESSION }),
  methods: {
    ...accountMethods({
      [SESSION]: { owner: LANE, data: bytes(ascii("NLC1"), u32(0)) },
      [MODEL]: { owner: LLM_DEVNET, data: modelData(PIECES) },
    }),
    getSlot: 30,
    getTransaction: asked,
    getSignaturesForAddress: [],
    getBlock: blocksFrom(
      { 5: [asked], 8: [transaction({ instructions: [inConversation(bytes(u8(4), u32(9)))] })] },
      { 7: [answer] },
    ),
  },
};

test("groups the latest line's transactions on the model lane as the old page does", async () => {
  const old = oldRows(await openOldPage(laneScript, `#/address/${SESSION}`));
  const reading = await readingOf(laneScript);

  const report = await readAddress(reading, SESSION, noPause);

  if (report.kind !== "account" || report.latest?.phases.kind !== "lane") {
    throw new Error("the latest line was not read");
  }
  expect(old.rows).toHaveLength(3);
  expect(newRows(laneStages(report.latest.phases, describeContext(reading).promptOf))).toEqual(old);
});

test("says what a lane question asked, from the model's vocabulary, as the old page does", async () => {
  const view = await openOldPage(laneScript, `#/tx/${SIGNATURE}`);

  const report = await readTransaction(await readingOf(laneScript), SIGNATURE);

  expect(report.words).toBe("user\nWhy?<|im_end|>");
  expect(textOf(report.sentence)).toBe(textsOf(view, ".summary__text")[0]);
});
