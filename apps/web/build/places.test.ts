import { expect, test } from "vite-plus/test";
import { movedFileAt } from "./places.ts";

test.for([
  ["/docs/", "docs/index.html"],
  ["/docs/index.html", "docs/index.html"],
  ["/docs/quickstart.html", "docs/quickstart.html"],
  ["/404.html", "404.html"],
  ["/docs/programs.html", null],
  ["/docs/roadmap/", null],
  ["/docs/frame/layout.css", null],
] as const)("the moved page at %s is %s", ([address, expected]) => {
  expect(movedFileAt(address)).toBe(expected);
});
