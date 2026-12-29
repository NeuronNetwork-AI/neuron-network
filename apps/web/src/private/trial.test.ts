import { expect, test } from "vite-plus/test";
import { readTrial } from "./trial.ts";

const line = (machine: string, model: string) =>
  JSON.stringify({ machine, lockKey: `${machine}-key`, model });

test("a build without a list has no trial", () => {
  expect([undefined, "", "\n"].map(readTrial)).toEqual([null, null, null]);
});

test("the list's first model is asked, on the machines that hold it", () => {
  const list = [line("m1", "small"), line("m2", "large"), line("m3", "small"), ""].join("\n");

  expect(readTrial(list)).toEqual({
    model: "small",
    machines: [
      { machine: "m1", lockKey: "m1-key" },
      { machine: "m3", lockKey: "m3-key" },
    ],
  });
});

test.for(["{}", '{"machine":"m1"}', '{"machine":"m1","model":"small"}', "[]", "not json"])(
  "a line that isn't a machine stops the page: %s",
  (bad) => {
    expect(() => readTrial(bad)).toThrow();
  },
);
