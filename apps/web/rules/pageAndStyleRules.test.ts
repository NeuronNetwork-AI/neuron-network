import { expect, test } from "vite-plus/test";
import { problemsIn } from "./pageAndStyleRules.ts";

const linesOf = (count: number) => "a { color: red; }\n".repeat(count);

test("a stylesheet of 150 lines without comments has no problem", () => {
  expect(problemsIn(".css", `${linesOf(150)}\n\n`)).toEqual([]);
});

test("a stylesheet one line over the limit is reported with its length", () => {
  expect(problemsIn(".css", linesOf(151))).toEqual(["has 151 lines, over the limit of 150"]);
});

test("a comment in a stylesheet is reported", () => {
  expect(problemsIn(".css", "a { color: red; } /* why */")).toEqual(["has a comment"]);
});

test("a comment in a page is reported", () => {
  expect(problemsIn(".html", "<p>Hello</p><!-- why -->")).toEqual(["has a comment"]);
});
