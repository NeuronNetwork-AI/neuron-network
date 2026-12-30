import { expect, test } from "vite-plus/test";
import { parseIdl } from "./parseIdl.ts";

const idlWithArgumentOfType = (type: unknown) => ({
  address: "Prog111",
  instructions: [{ name: "keep", args: [{ name: "value", type }], accounts: [] }],
});

test.for([
  ["a key", "pubkey", "Pubkey"],
  ["a fixed-size array", { array: ["u8", 32] }, "[u8; 32]"],
  [
    "an optional list of arrays",
    { option: { vec: { array: ["u8", 16] } } },
    "Option<Vec<[u8; 16]>>",
  ],
  ["a named type", { defined: { name: "Rules" } }, "Rules"],
  ["a list of a named type", { vec: { defined: { name: "Mark" } } }, "Vec<Mark>"],
] as const)("%s is written as Rust writes it", ([, type, expected]) => {
  const idl = parseIdl(idlWithArgumentOfType(type), "neuron_example");

  expect(idl.instructions[0]?.args[0]?.type).toBe(expected);
});

test.for([
  ["nothing at all", undefined],
  ["no address", { instructions: [] }],
  ["an argument without a type", idlWithArgumentOfType(undefined)],
  ["an array without a length", idlWithArgumentOfType({ array: ["u8"] })],
])("an IDL with %s is refused, naming the program", ([, idl]) => {
  expect(() => parseIdl(idl, "neuron_example")).toThrow(
    "the IDL of neuron_example is not one this page can show",
  );
});
