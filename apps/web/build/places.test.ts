import { expect, test } from "vite-plus/test";
import { pageFileAt, sourceUrl } from "./places.ts";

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

test.for([
  ["/story/story.css", "/story/story.css?import"],
  ["/story/story.css?t=5", "/story/story.css?t=5&import"],
  ["/story/story.css?import", "/story/story.css?import"],
  ["/site.css", "/site.css"],
  ["/brand/neuron-mark.png", "/brand/neuron-mark.png"],
] as const)(
  "%s is asked for as %s, so an old file can't stand in for a new one",
  ([url, asked]) => {
    expect(sourceUrl(url)).toBe(asked);
  },
);
