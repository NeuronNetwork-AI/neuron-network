import { expect, test } from "vite-plus/test";
import { LANE, SYSTEM_PROGRAM, TOKEN_PROGRAM } from "./programs/labels.ts";
import { readAddress } from "./reads/address.ts";
import { accountMethods, modelData, sessionData } from "./testing/fakeAccounts.ts";
import type { FakeAccount } from "./testing/fakeAccounts.ts";
import { address, ascii, bytes, filled, key, u32, u64, u8 } from "./testing/bytes.ts";
import { fromHex, idlOf, sampleFields, SHOWN, typeFields } from "./testing/idlData.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { noPause, readingOf } from "./testing/reading.ts";
import { pairs } from "./testing/shownText.ts";
import { textOf } from "./words/parts.ts";
import { shownFields } from "./words/shownValue.ts";

const SUBJECT = address(50);
const MODEL = address(51);

function details(view: Element) {
  const found = [...view.querySelectorAll(".ex-section")].find(
    (each) => each.querySelector("h2")?.textContent === "Details",
  );
  return [...(found?.querySelectorAll("dl.kvs > dt") ?? [])].map((label) => [
    label.textContent,
    label.nextElementSibling?.textContent,
  ]);
}

async function bothWays(account: FakeAccount, extra: Record<string, unknown> = {}, at = SUBJECT) {
  const accounts = {
    [at]: account,
    [MODEL]: { owner: address(60), data: modelData(["", "<s>", " Hi", " there"]) },
  };
  const methods = { ...accountMethods(accounts), getSignaturesForAddress: [], ...extra };
  const view = await openOldPage({ methods }, `#/address/${at}`);
  const old = {
    title: view.querySelector("h1")?.textContent,
    sentence: textsOf(view, ".summary__text")[0],
    details: details(view),
  };
  const reading = await readingOf({ methods });
  const report = await readAddress(reading, at, noPause);
  const context = { directory: reading.known.directory };
  const now = {
    title: report.title,
    sentence: textOf(report.sentence),
    details:
      report.kind === "account"
        ? pairs(shownFields(report.details, { ...context, decimals: report.decimals }))
        : [],
  };
  return { old, now };
}

const header = (magic: string, ...rest: number[][]) => bytes(ascii(magic), ...rest);
const session = (done: number, tokens: number[], prompt: number) =>
  sessionData({ tokens, prompt, done, model: 51, temperature: 52_429, partLayers: 2 });
const wholeModel = (state: number, parts: number) =>
  header(
    "NMDL",
    u32(state),
    u32(5000),
    u32(parts),
    key(2),
    key(0xab),
    filled(16, 0),
    key(3),
    key(4),
  );
const llmOwned = (data: Uint8Array) => ({ owner: address(70), data });
const lane = (data: Uint8Array) => ({ owner: LANE, data });

const accounts: [string, FakeAccount][] = [
  ["a locked model", llmOwned(wholeModel(1, 1))],
  ["a model in parts being checked", llmOwned(wholeModel(2, 3))],
  ["a model still uploading", llmOwned(wholeModel(0, 1))],
  ["a model's part", llmOwned(header("NMPT", u32(1), u32(10_000_000), u32(555), key(2)))],
  ["a session's memory", llmOwned(header("NSKV", u32(0), filled(8, 0), key(2), filled(20, 1)))],
  ["a session being written", llmOwned(session(0, [1, 2, 3], 2))],
  ["a session ready for a turn", llmOwned(session(1, [1, 2], 2))],
  ["a finished session", llmOwned(session(1, [1, 2, 3], 2))],
  ["a full session", llmOwned(session(2, [1, 2, 3], 1))],
  ["a session at its limit", llmOwned(session(3, [1, 2, 3], 1))],
  [
    "a model's terms",
    lane(
      header("NLMD", u32(1), key(51), u64(20), u64(400), u32(32_000), u32(1), u32(2048), u32(0)),
    ),
  ],
  ["the lane's rules", lane(header("NLRU", u32(1), u64(1), u64(4096)))],
  ["a program", { owner: address(80), data: bytes(u8(1)), executable: true }],
  ["a wallet", { owner: SYSTEM_PROGRAM, data: bytes() }],
  ["an account of an unknown program", { owner: address(81), data: bytes(u8(1), u8(2)) }],
  [
    "a token mint",
    {
      owner: TOKEN_PROGRAM,
      data: bytes(u32(1), key(2), u64(1_234_567_890n), u8(6), filled(37, 0)),
    },
  ],
  [
    "a token account",
    {
      owner: TOKEN_PROGRAM,
      data: bytes(key(51), key(2), u64(18_000_000_000_000_000_001n), filled(93, 0)),
    },
  ],
];

test.each(accounts)("describes %s as the old page does", async (_, account) => {
  const { old, now } = await bothWays(account);

  expect(now).toEqual(old);
});

const idlAccounts = SHOWN.flatMap((program) =>
  [...idlOf(program).accounts].map(([tag, name]) => ({ program, tag, name })),
);

test.each(idlAccounts)("describes a $program $name account as the old page does", async (each) => {
  const idl = idlOf(each.program);
  const data = bytes(fromHex(each.tag), sampleFields(typeFields(each.name, idl), idl));

  const { old, now } = await bothWays({ owner: idl.address, data });

  expect(old.details.length).toBeGreaterThan(0);
  expect(now).toEqual(old);
});

const conversation = (over: object) => ({
  value: {
    tokens: [1, 2],
    capacity: 4096,
    status: "idle",
    model: MODEL,
    owner: address(2),
    balance: 1_500_000,
    sampling: { tempQ16: 0, minPQ16: 0 },
    ...over,
  },
});

const conversations: [string, unknown][] = [
  [
    "a conversation waiting for its answer",
    conversation({ status: "waiting", request: { slot: 1234 } }),
  ],
  [
    "a conversation with an answer",
    conversation({ lastAnswerSlot: 99, sampling: { tempQ16: 45_875, minPQ16: 3277 } }),
  ],
  ["a new conversation", conversation({})],
  ["a conversation the node cannot read", { error: { code: -32000, message: "no" } }],
];

test.each(conversations)("describes %s as the old page does", async (_, getConversation) => {
  const account = lane(header("NLC1", u32(0)));

  const { old, now } = await bothWays(account, { getConversation });

  expect(now).toEqual(old);
});

test("describes an address with no account as the old page does", async () => {
  const methods = { getAccountInfo: { value: null }, getSignaturesForAddress: [] };
  const view = await openOldPage({ methods }, `#/address/${SUBJECT}`);
  const reading = await readingOf({ methods });

  const report = await readAddress(reading, SUBJECT, noPause);

  expect(textOf(report.sentence)).toBe(textsOf(view, ".summary__text")[0]);
});
