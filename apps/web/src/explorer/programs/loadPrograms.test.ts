import { expect, test } from "vite-plus/test";
import { fakeNode, reply } from "../testing/fakeNode.ts";
import { fieldName } from "./fieldNames.ts";
import { createDirectory } from "./labels.ts";
import { loadPrograms } from "./loadPrograms.ts";

const SETTLEMENT = "H4aBnfGbGEyb14RtNt5sQJ7eUZHnBozn69Q1uZK8eqKf";

test("decodes and names the four programs the explorer shows", async () => {
  const directory = createDirectory();

  const programs = await loadPrograms(fakeNode({ methods: {} }), directory);

  expect([...programs.values()].map((program) => program.label).sort()).toEqual([
    "Neuron Allowance",
    "Neuron Bridge",
    "Neuron Receipts",
    "Neuron Settlement",
  ]);
});

test.each([
  ["cannot be fetched", async () => Promise.reject(new TypeError("down"))],
  ["is not JSON", async () => reply(200, "<html>")],
  ["is not an IDL", async () => reply(200, { address: SETTLEMENT, instructions: [{}] })],
])("works without an IDL that %s", async (_, fetchIdl) => {
  const programs = await loadPrograms(fetchIdl, createDirectory());

  expect(programs.size).toBe(0);
});

test("turns a field it has no words for into words", () => {
  expect([fieldName("daily_limit"), fieldName("max_length")]).toEqual([
    "Daily limit",
    "Longest story",
  ]);
});
