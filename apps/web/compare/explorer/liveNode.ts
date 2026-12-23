import { accountMethods, sessionData } from "../../src/explorer/testing/fakeAccounts.ts";
import type { FakeAccount } from "../../src/explorer/testing/fakeAccounts.ts";
import { ascii, bytes, filled, key } from "../../src/explorer/testing/bytes.ts";
import type { NodeScript } from "../../src/explorer/testing/fakeNode.ts";
import { LLM_DEVNET } from "../../src/explorer/programs/labels.ts";
import { blockOf, PROMPT_SLOT, slotsBetween } from "./blocks.ts";
import {
  BEN_SESSION,
  CONVERSATION,
  HEAD,
  LILY_KEY,
  LILY_SESSION,
  MODEL,
  modelAccount,
  SERVER,
  SESSION,
  signature,
} from "./words.ts";

export type Story = "shared" | "writing" | "lane" | "asked";

const cast = [
  { id: "lily", name: "Lily", session: LILY_SESSION, lines: 12, signer: LILY_KEY },
  { id: "ben", name: "Ben", session: BEN_SESSION, lines: 9, linesOnChain: 4 },
  { id: "narrator", name: "Narrator", session: SESSION, lines: 3 },
];

function turnsOf(lane: boolean) {
  const session = lane ? CONVERSATION : SESSION;
  const shared = { promptTx: signature(1), session, stepTxs: lane ? 0 : 24 };
  const slots = lane ? [PROMPT_SLOT, PROMPT_SLOT + 2] : [PROMPT_SLOT, 992];
  const answerSlot = lane ? PROMPT_SLOT + 2 : undefined;
  const older = { n: 6, who: "narrator", name: "Narrator", line: "The night was quiet." };
  return [
    { ...shared, n: 7, who: "lily", name: "Lily", line: "Hello friend.", slots, answerSlot },
    { ...older, slots: [950, 950], stepTxs: 3 },
  ];
}

export function liveInfo(story: Story) {
  const lane = story === "lane" || story === "asked";
  const turns = turnsOf(lane);
  const asked = story === "asked" || story === "writing";
  return {
    chain: 3,
    program: LLM_DEVNET,
    model: MODEL,
    session: lane ? CONVERSATION : SESSION,
    lane,
    cast,
    turns: story === "asked" ? turns.slice(1) : turns,
    now: asked ? { who: "ben", n: 8 } : undefined,
    keys: { from: 1 },
    turnsOnChain: 7,
  };
}

const writingSession: FakeAccount = {
  owner: LLM_DEVNET,
  data: sessionData({ tokens: [1, 1, 2], prompt: 2, done: 0, model: 42 }),
};

export const liveAccounts: Readonly<Record<string, FakeAccount>> = {
  [MODEL]: modelAccount,
  [SESSION]: writingSession,
  [LILY_SESSION]: { owner: LLM_DEVNET, data: bytes(key(44), ascii("NSS1"), filled(100, 0)) },
  [SERVER]: { owner: "11111111111111111111111111111111", data: bytes() },
};

type Options = { readonly transactionDetails: string };

export function liveNode(story: Story, extra: Record<string, unknown> = {}): NodeScript {
  const lane = story === "lane" || story === "asked";
  const methods = {
    ...accountMethods(liveAccounts),
    getSlot: HEAD,
    getBlocks: ([first, last]: [number, number]) => slotsBetween(first, last),
    getBlock: ([slot, options]: [number, Options]) =>
      blockOf(slot, lane, options.transactionDetails),
    getSignaturesForAddress: [],
    getConversation: { value: { owner: SERVER } },
    ...extra,
  };
  return { methods, info: liveInfo(story) };
}
