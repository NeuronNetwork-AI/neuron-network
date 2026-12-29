import { expect, test } from "vite-plus/test";
import { countersOf, keyOf, pageOf, rowsOf } from "./listRows.ts";
import { parseOperatorList } from "./operatorList.ts";
import type { OperatorList } from "./operatorList.ts";
import { checker, writer } from "./testOperators.ts";

function listWith(changes: object): OperatorList {
  const empty = { list: [], writers: [], pending: [], count: 0, reports: 0 };
  const parsed = parseOperatorList({ at: "2026-12-20T12:00:00Z", ...empty, ...changes });
  if (parsed.kind !== "listed") throw new Error("the list did not parse");
  return parsed.list;
}

test("the ones working come first, then the pending, then the rest", () => {
  const list = listWith({
    list: [checker({ key: "quiet", active: false }), checker({ key: "on" })],
    writers: [writer({ key: "out", out: true }), writer({ key: "writing" })],
    pending: [{ key: "joining", job: "writes", since: null }],
  });

  expect(rowsOf(list).map(keyOf)).toEqual(["writing", "on", "joining", "out", "quiet"]);
});

test("a machine reconnecting after a restart stays with the working ones", () => {
  const list = listWith({
    list: [
      checker({ key: "quiet", active: false }),
      checker({ key: "away", active: false, reconnecting: true }),
    ],
  });

  expect(rowsOf(list).map(keyOf)).toEqual(["away", "quiet"]);
});

test("the counters add both jobs together and count every answer written", () => {
  const writers = [writer({ written: 10 }), writer({ written: 32, out: true })];

  const counters = countersOf(listWith({ writers, count: 40, reports: 1200 }));

  expect(counters).toEqual({ operators: 42, joining: 0, answers: 42, reports: 1200 });
});

test("a server that lends no work gives a list of checking nodes only", () => {
  const list = listWith({ list: [checker({ key: "only" })], writers: null });

  expect(rowsOf(list).map(keyOf)).toEqual(["only"]);
});

test.for([
  ["a page past the end shows the last one", 9, 3],
  ["a page before the start shows the first one", 0, 1],
] as const)("%s", ([, asked, shown]) => {
  const all = Array.from({ length: 60 }, (_, index) => index);

  expect(pageOf(all, asked).at).toBe(shown);
});
