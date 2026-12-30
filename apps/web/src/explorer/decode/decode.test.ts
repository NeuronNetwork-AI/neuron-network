import { expect, test } from "vite-plus/test";
import {
  createDirectory,
  LANE,
  LLM_DEVNET,
  PQ_PROGRAM,
  TOKEN_PROGRAM,
} from "../programs/labels.ts";
import * as labels from "../programs/labels.ts";
import { ascii, base58, bytes, filled, u16, u32, u64, u8 } from "../testing/bytes.ts";
import { decodeInstruction } from "./instruction.ts";
import { decodeLlmAccount } from "./llmAccount.ts";
import { llmSaid } from "./llmSaid.ts";
import { decodeTokenAccount } from "./tokenAccount.ts";
import { textFields } from "./value.ts";

const known = { directory: createDirectory(), programs: new Map() };

const decode = (program: string, data: Uint8Array) =>
  decodeInstruction(
    { programIdIndex: 0, accounts: [1], data: base58(data) },
    [program, "A"],
    known,
  );

test("reads a StartSession's settings and its word pieces", () => {
  const data = bytes(u8(3), u16(1500), u32(52_429), u32(3277), u64(77), u16(5), u16(9));

  const { args, prompt } = decode(LLM_DEVNET, data);

  expect(prompt).toEqual([5, 9]);
  expect(args).toEqual(
    textFields({
      max_length: "1,500 word pieces",
      sampling: "Temperature 0.80, min-p 0.05, seed 77",
      prompt_tokens: "2 word pieces",
    }),
  );
});

test.each([
  ["a StartSession cut short", LLM_DEVNET, bytes(u8(3), u16(1), u32(0), u16(1))],
  ["a StartSession with half a word piece", LLM_DEVNET, bytes(u8(3), filled(18, 0), u8(1))],
  ["a Step cut short", LLM_DEVNET, bytes(u8(4), u8(1))],
  ["an Ask cut short", LANE, bytes(u8(2), u32(1))],
  ["an Add with half a word piece", LANE, bytes(u8(1), u16(1))],
  ["a compute limit cut short", labels.COMPUTE_BUDGET_PROGRAM, bytes(u8(2), u8(1))],
  ["a transfer cut short", labels.SYSTEM_PROGRAM, bytes(u32(2), u32(1))],
])("says nothing about the numbers of %s", (_, program, data) => {
  const { args, prompt, name } = decode(program, data);

  expect({ args, prompt }).toEqual({ args: [], prompt: undefined });
  expect(name).not.toBe("unknown");
});

test("keeps every digit of the largest transfer", () => {
  const data = bytes(u32(2), u64(18_446_744_073_709_551_615n));

  expect(decode(labels.SYSTEM_PROGRAM, data).args).toEqual([
    { name: "lamports", value: { kind: "number", value: 18_446_744_073_709_551_615n } },
  ]);
});

test.each([
  ["no data", PQ_PROGRAM],
  ["no data for a token", TOKEN_PROGRAM],
])("leaves an instruction with %s unnamed", (_, program) => {
  expect(decode(program, bytes()).name).toBe("unknown");
});

test("attributes what was written to the language model program and learns its address", () => {
  const directory = createDirectory();
  const logs = [
    "Program Model1 invoke [1]",
    "Program log: Hello",
    "Program log: sha256 " + "a".repeat(64),
    "Program log: units 6 tokens 1 pos 3 done 2",
    "Program Model1 success",
    "Program Other invoke [1]",
    "Program log: not this",
    "Program Other success",
  ];

  const said = llmSaid(logs, directory);

  expect(said).toEqual({ text: "Hello", tokens: 1, done: 2 });
  expect([directory.isLlm("Model1"), directory.label("Model1")]).toEqual([
    true,
    "Language model program",
  ]);
});

test("says nothing for a transaction the language model did not log in", () => {
  expect(llmSaid(["Program log: hi"], createDirectory())).toBeUndefined();
});

const session = (total: number, prompt: number) =>
  bytes(
    filled(32, 1),
    ascii("NSS1"),
    u32(64),
    filled(8, 0),
    u32(total),
    u32(prompt),
    filled(96, 0),
  );

test("counts what a session's answer added after the prompt", () => {
  const account = decodeLlmAccount("o", session(10, 4), createDirectory());

  expect(account).toMatchObject({ kind: "session", total: 10, written: 6, done: 0 });
});

test.each([
  ["a prompt longer than the session", session(3, 4)],
  ["a session cut short", session(10, 4).slice(0, 100)],
  ["a model cut short", bytes(ascii("NMDL"), filled(20, 0))],
  ["nothing", bytes()],
])("cannot read %s", (_, data) => {
  expect(decodeLlmAccount("o", data, createDirectory())).toBeNull();
});

test("cannot read a token account that is too short", () => {
  expect(decodeTokenAccount(TOKEN_PROGRAM, bytes(filled(100, 0)))).toBeNull();
});

test("decodes instruction data longer than a transaction can carry", () => {
  const data = bytes(u8(1), filled(1300, 0));

  expect(decode(LLM_DEVNET, data).name).not.toBe("unknown");
});
