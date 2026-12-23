import { expect, test } from "vite-plus/test";
import { pageFileAt } from "./places.ts";

test.for([
  ["/docs/", "docs/index.html"],
  ["/docs/index.html", "docs/index.html"],
  ["/docs/quickstart.html", "docs/quickstart.html"],
  ["/404.html", "404.html"],
  ["/explorer/", "explorer/index.html"],
  ["/", "index.html"],
  ["/nothing/", null],
  ["/docs/frame/layout.css", null],
] as const)("the page at %s is %s", ([address, expected]) => {
  expect(pageFileAt(address)).toBe(expected);
});
