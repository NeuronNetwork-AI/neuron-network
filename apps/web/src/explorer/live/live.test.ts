import { expect, test } from "vite-plus/test";
import { createDirectory, LLM_DEVNET } from "../programs/labels.ts";
import { glossaryFacts } from "../words/glossaryFacts.ts";
import { postQuantumFields } from "../words/absentSentence.ts";
import { address, ascii, base64, bytes, filled, key, u8 } from "../testing/bytes.ts";
import { accountMethods, modelData } from "../testing/fakeAccounts.ts";
import { readingOf } from "../testing/reading.ts";
import { postQuantumKey } from "../reads/pqKey.ts";
import { summarize } from "../reads/summaries.ts";
import { loadVocab } from "../story/loadVocab.ts";
import { tokensText } from "../story/tokensText.ts";
import { transaction } from "../testing/transactions.ts";
import { readChainHeads } from "./chainHeads.ts";
import { createServerNamer } from "./nameServer.ts";
import { lineSoFar, nowWriting } from "./nowWriting.ts";
import { recentBlocks } from "./recentBlocks.ts";
import { whoseTurn } from "./turns.ts";

const SESSION = address(41);
const lily = { id: "lily", name: "Lily", session: SESSION, lines: 1, signer: address(5) };
const info = {
  chain: 7,
  program: LLM_DEVNET,
  model: address(42),
  cast: [lily],
  turns: [{ n: 1, who: "lily", name: "Lily", line: "Hi", slots: [4, 6] }],
};

test("names a terminal's accounts from its info", async () => {
  const { known, chain } = await readingOf({ methods: {}, info });

  expect([SESSION, address(5), address(42)].map((at) => known.directory.label(at))).toEqual([
    "Lily's session",
    "Lily's key",
    "Language model",
  ]);
  expect([chain?.shared, chain?.lane]).toEqual([false, false]);
});

test("names whoever signs the first session's prompts as the story's server", async () => {
  const getAccountInfo = { value: { data: [base64(bytes(key(9))), "base64"] } };
  const { rpc, chain } = await readingOf({ methods: { getAccountInfo }, info });
  const directory = createDirectory();

  if (chain) await createServerNamer(rpc, directory)(chain);

  expect(directory.label(address(9))).toBe("The story's server");
});

test("a story that has no session yet is still read, with nobody writing", async () => {
  const waiting = [
    { ...lily, session: null },
    { ...lily, id: "ben", session: null },
  ];
  const methods = { getSlot: 40, getMultipleAccounts: { value: [] } };
  const reading = await readingOf({ methods, info: { ...info, session: null, cast: waiting } });
  if (!reading.chain) throw new Error("no chain");

  await createServerNamer(reading.rpc, reading.known.directory)(reading.chain);
  const { slot, lastSlots, heads } = await readChainHeads(reading, reading.chain);

  expect([slot, lastSlots, heads]).toEqual([40, [-1, -1], [null, null]]);
  expect(whoseTurn(reading.chain, lastSlots).inProgress).toBe(false);
});

test("heads and last blocks stay with their own character when one has no session", async () => {
  const cast = [{ ...lily, id: "ben", session: null }, lily];
  const methods = {
    getSlot: 40,
    getMultipleAccounts: { value: [{ data: ["AQI=", "base64"] }] },
    getSignaturesForAddress: [{ signature: "s", slot: 12 }],
  };
  const reading = await readingOf({ methods, info: { ...info, cast } });
  if (!reading.chain) throw new Error("no chain");

  const { lastSlots, heads } = await readChainHeads(reading, reading.chain);

  expect([lastSlots, heads]).toEqual([
    [-1, 12],
    [null, Uint8Array.of(1, 2)],
  ]);
});

test("a line over more blocks than a page can fetch is shown without its blocks", async () => {
  const [line] = info.turns;
  const turns = [
    { ...line, slots: [100, 601] },
    { ...line, slots: [100, 600] },
    { ...line, slots: [1, 1e9] },
  ];

  const { chain } = await readingOf({ methods: {}, info: { ...info, turns } });

  expect(chain?.turns.map(({ slots }) => slots)).toEqual([undefined, [100, 600], undefined]);
});

test("a session written to after the last line is mid-line", async () => {
  const methods = {
    getSlot: 40,
    getMultipleAccounts: { value: [null] },
    getSignaturesForAddress: [{ signature: "s", slot: 12 }],
  };
  const reading = await readingOf({ methods, info });
  if (!reading.chain) throw new Error("no chain");

  const { slot, lastSlots, heads } = await readChainHeads(reading, reading.chain);

  expect([slot, lastSlots, heads]).toEqual([40, [12], [null]]);
  expect(whoseTurn(reading.chain, lastSlots)).toMatchObject({
    active: 0,
    inProgress: true,
    lastEnd: 8,
  });
});

test.each([
  ['Hello there" said', "lily", false, "Hello there"],
  ['Lily says "Yes" and', "lily", true, "Yes"],
  ["No quote yet", "lily", true, ""],
  ['She said "no".\nThen', "narrator", true, 'She said "no".'],
])("cuts %j for %s where the terminal does", (written, member, shared, line) => {
  expect(lineSoFar(written, member, shared)).toBe(line);
});

test("has nothing to show for a session head that is not one", async () => {
  const reading = await readingOf({ methods: {}, info });

  expect(await nowWriting(reading, [bytes(filled(100, 0))], 0)).toBeNull();
});

test("keeps confirmed blocks so only new ones are fetched", async () => {
  const fetched: number[] = [];
  const methods = {
    getBlocks: [8, 9],
    getBlock: ([slot]: [number]) => {
      fetched.push(slot);
      return { blockTime: 100, signatures: ["a", "b"] };
    },
  };
  const reading = await readingOf({ methods });

  await recentBlocks(reading, 9, 60);
  const blocks = await recentBlocks(reading, 9, 60);

  expect(fetched).toEqual([8, 9]);
  expect(blocks[0]).toEqual({ slot: 8, time: 100, transactions: 2, answers: 0 });
});

test("caches nothing from a view that has been left", async () => {
  const methods = { getBlocks: [8], getBlock: { signatures: [] } };
  const reading = await readingOf({ methods });
  const left = () => {
    throw new Error("stale");
  };

  await expect(recentBlocks({ ...reading, check: left }, 9, 60)).rejects.toThrow("stale");
  expect(reading.caches.blocks.size).toBe(0);
});

test("fetches devnet summaries five at a time with a pause between", async () => {
  const methods = { getTransaction: transaction({ instructions: [{ program: "P" }] }) };
  const reading = await readingOf({ methods });
  const pauses: number[] = [];
  const signatures = ["1", "2", "3", "4", "5", "6"];

  const summaries = await summarize(reading, signatures, async (ms) => void pauses.push(ms));

  expect(pauses).toEqual([1200]);
  expect(summaries.filter(Boolean)).toHaveLength(6);
});

test("turns word pieces into text without a space after the start", async () => {
  const methods = accountMethods({
    M: { owner: LLM_DEVNET, data: modelData(["", "<s>", " Once", " more"]) },
  });
  const { rpc, caches } = await readingOf({ methods });

  const vocab = await loadVocab({ rpc, vocabs: caches.vocabs }, "M");

  expect(tokensText([1, 2, 3, 900], vocab)).toBe("Once more");
  expect(glossaryFacts(vocab)).toEqual({
    layers: "all 1 of the model's layers",
    vocab: "a vocabulary of 4",
    size: "613 bytes of weights",
  });
});

test.each([
  ["a model that is too short", bytes(ascii("NMDL"))],
  ["a model claiming a vocabulary of billions", modelData(["a"]).fill(255, 120, 124)],
  [
    "a model whose words go back over each other",
    modelData(["ab", "cd"]).fill(3, 676, 677).fill(2, 680, 681),
  ],
])("cannot read the words of %s", async (_, data) => {
  const methods = accountMethods({ M: { owner: LLM_DEVNET, data } });
  const { rpc, caches } = await readingOf({ methods });

  await expect(loadVocab({ rpc, vocabs: caches.vocabs }, "M")).rejects.toThrow(
    "can't read this model",
  );
});

const record = (owner: number) =>
  bytes(u8(1), u8(1), u8(1), filled(5, 0), key(owner), key(0xcd), filled(2, 0));
const sha256 = async () => Uint8Array.from(key(8));
const PQ = "NeuronPostQuantumKeys1111111111111111111111";

test.each([
  ["that names the address", 5, "ML-DSA-44"],
  ["that names another", 6, undefined],
])("reads a post-quantum key from a record %s", async (_, owner, scheme) => {
  const methods = accountMethods({ [address(8)]: { owner: PQ, data: record(owner) } });
  const reading = await readingOf({ methods, info: { ...info, keys: { from: 0 } } });

  const found = await postQuantumKey(reading, address(5), sha256);

  expect(found?.scheme).toBe(scheme);
});

test("says when a key is required", () => {
  const key5 = { record: "r", scheme: "ML-DSA-44", required: true, fingerprint: "ab" };

  expect(postQuantumFields(key5)[1]).toEqual({
    name: "needed",
    value: {
      kind: "text",
      text: "Yes. Nothing this address signs is accepted without this key's signature too.",
    },
  });
});
