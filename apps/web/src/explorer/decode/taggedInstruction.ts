import { ByteReader, readOrNull } from "../bytes/reader.ts";
import { LANE_ARGS } from "./laneArgs.ts";
import { LLM_ARGS } from "./llmArgs.ts";
import type { ReadArgs } from "./llmArgs.ts";
import { named, undecoded } from "./instructionShape.ts";
import type { Decoded } from "./instructionShape.ts";

type Definition = readonly [name: string, plain: string, accounts: readonly string[]];

type Table = {
  readonly lane: boolean;
  readonly definitions: ReadonlyMap<number, Definition>;
  readonly args: ReadonlyMap<number, ReadArgs>;
  readonly extraAccounts: ReadonlyMap<number, string>;
  readonly anyExtra: string | undefined;
};

const SESSION = ["session", "model", "authority"];
const MODEL = ["model", "authority"];
const TALK = ["conversation", "owner"];
const PAID = ["conversation", "owner", "model_terms", "system_program"];

const LLM_TABLE: Table = {
  lane: false,
  definitions: new Map<number, Definition>([
    [0, ["InitModel", "Create the model account", MODEL]],
    [1, ["WriteModel", "Upload part of the model", MODEL]],
    [2, ["FinalizeModel", "Check the model and lock it for good", MODEL]],
    [3, ["StartSession", "Start a turn: send the story so far to the model", SESSION]],
    [4, ["Step", "Run part of the model and write the next word pieces", ["session", "model"]]],
    [
      5,
      [
        "CloseModel",
        "Delete an unfinished model upload and return its deposit",
        [...MODEL, "recipient"],
      ],
    ],
    [
      6,
      [
        "CloseSession",
        "Close a story session and return its deposit",
        ["session", "authority", "recipient"],
      ],
    ],
    [7, ["SealModel", "Hash and check part of a big model before it's locked", MODEL]],
    [8, ["Append", "Ask the model the next question in the story", SESSION]],
    [9, ["StartSessionWith", "Start a story session that keeps its memory in parts", SESSION]],
    [10, ["Rewind", "Take back the words a line didn't use", SESSION]],
  ]),
  args: LLM_ARGS,
  extraAccounts: new Map([
    [4, "model or memory part"],
    [6, "memory part"],
    [9, "memory part"],
  ]),
  anyExtra: "model part",
};

const LANE_TABLE: Table = {
  lane: true,
  definitions: new Map<number, Definition>([
    [0, ["Open", "Open a conversation with the model", PAID]],
    [1, ["Add", "Add words to the conversation", TALK]],
    [2, ["Ask", "Ask the model to answer", PAID]],
    [3, ["Cancel", "Call off a question before it's answered", TALK]],
    [4, ["Rewind", "Take the conversation back to its first words", TALK]],
    [5, ["Withdraw", "Take SOL back out of the conversation", TALK]],
    [6, ["Close", "Close the conversation and return its deposit", TALK]],
  ]),
  args: LANE_ARGS,
  extraAccounts: new Map(),
  anyExtra: undefined,
};

function decodeTagged(table: Table, data: Uint8Array, keys: readonly string[]): Decoded {
  const base = { ...undecoded(keys), isNeuron: true, lane: table.lane };
  const tag = data[0];
  const definition = tag === undefined ? undefined : table.definitions.get(tag);
  if (tag === undefined || !definition) return { ...base, name: `instruction ${tag ?? "?"}` };
  const [name, plain, accounts] = definition;
  const extra = table.extraAccounts.get(tag) ?? table.anyExtra;
  const read = table.args.get(tag);
  const args = read && readOrNull(() => read(new ByteReader(data).skip(1)));
  return { ...base, name, plain, accounts: named(keys, accounts, extra), ...args };
}

export const decodeLlmInstruction = (data: Uint8Array, keys: readonly string[]) =>
  decodeTagged(LLM_TABLE, data, keys);

export const decodeLaneInstruction = (data: Uint8Array, keys: readonly string[]) =>
  decodeTagged(LANE_TABLE, data, keys);
