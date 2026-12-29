import { expect, test } from "vite-plus/test";
import { LANE, LLM_DEVNET, LLM_DEVNET_MODEL, LLM_DEVNET_STORY } from "./programs/labels.ts";
import { readAddress } from "./reads/address.ts";
import { readHome } from "./reads/home.ts";
import { describeContext } from "./reading.ts";
import { address, ascii, bytes, u32, u8 } from "./testing/bytes.ts";
import { accountMethods, modelData, sessionData } from "./testing/fakeAccounts.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { noPause, readingOf } from "./testing/reading.ts";
import { transaction } from "./testing/transactions.ts";
import { describe } from "./words/describe.ts";
import { textOf } from "./words/parts.ts";

const STORY = address(41);
const MODEL = address(42);

const chatPieces = ["user\n", "<s>", " Why <b>?", "<|im_end|>"];
const plainPieces = ["", "<s>", " Once", " more"];

async function contentsBothWays(owner: string, data: Uint8Array, pieces: string[], extra = {}) {
  const accounts = accountMethods({
    [STORY]: { owner, data },
    [MODEL]: { owner: LLM_DEVNET, data: modelData(pieces) },
  });
  const methods = { ...accounts, getSignaturesForAddress: [], ...extra };
  const view = await openOldPage({ methods }, `#/address/${STORY}`);
  const report = await readAddress(await readingOf({ methods }), STORY, noPause);
  if (report.kind !== "account" || !report.contents) throw new Error("nothing to show");
  const { contents } = report;
  const rows =
    contents.kind === "chat"
      ? contents.rows.map((row) => `${row.who}: ${row.text}`)
      : [`${contents.prompt}${contents.text}`];
  return { old: textsOf(view, ".story"), now: rows };
}

test.each([
  ["a story", plainPieces, [1, 2, 3], 2],
  ["a chat", chatPieces, [1, 0, 2, 3, 2], 4],
])("shows what %s session holds as the old page does", async (_, pieces, tokens, prompt) => {
  const data = sessionData({ tokens, prompt, done: 1, model: 42 });

  const { old, now } = await contentsBothWays(LLM_DEVNET, data, pieces);

  expect(old.length).toBeGreaterThan(0);
  expect(now).toEqual(old);
});

test.each([
  ["a chat", "<|im_start|>user\nWhy?<|im_end|>\n<|im_start|>assistant\nBecause.<|im_end|>"],
  ["plain text", "Once upon a time"],
])("shows what a conversation of %s holds as the old page does", async (_, text) => {
  const getConversation = {
    value: {
      tokens: [1],
      capacity: 8,
      status: "idle",
      text,
      model: MODEL,
      owner: address(2),
      balance: 0,
      sampling: { tempQ16: 0, minPQ16: 0 },
    },
  };
  const data = bytes(ascii("NLC1"), u32(0));

  const { old, now } = await contentsBothWays(LANE, data, plainPieces, { getConversation });

  expect(now).toEqual(old);
});

const step = transaction({
  instructions: [{ program: LLM_DEVNET, accounts: [LLM_DEVNET_STORY], data: bytes(u8(4)) }],
});
const homeScript = {
  methods: {
    ...accountMethods({
      [LLM_DEVNET]: { owner: address(90), data: bytes(u8(1)), executable: true },
      [LLM_DEVNET_MODEL]: { owner: LLM_DEVNET, data: modelData(plainPieces) },
      [LLM_DEVNET_STORY]: {
        owner: LLM_DEVNET,
        data: sessionData({ tokens: [1, 2, 3], prompt: 2, done: 1, model: 42 }),
      },
    }),
    getSlot: 1000,
    getBlockHeight: 900,
    getTransactionCount: 12_345,
    getHealth: "ok",
    getSignaturesForAddress: [{ signature: "sig1", slot: 9, blockTime: null }],
    getTransaction: step,
  },
};

test("reads the devnet overview as the old page shows it", async () => {
  const view = await openOldPage(homeScript, "");
  const reading = await readingOf(homeScript);

  const report = await readHome(reading, noPause.pause);

  if (report.kind !== "model") throw new Error("the model was not found");
  const context = describeContext(reading);
  expect(report.opening?.text).toBeTruthy();
  expect(textsOf(view, ".ex-quote p")).toEqual([
    `${report.opening?.prompt}${report.opening?.text}`,
  ]);
  expect(textsOf(view, 'td[data-label="What it did"]')).toEqual(
    report.summaries.map((summary) => {
      const { kind, parts } = describe(summary, context);
      return `${kind}${textOf(parts)}`;
    }),
  );
});
