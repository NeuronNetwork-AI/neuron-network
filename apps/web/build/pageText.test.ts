import { JSDOM } from "jsdom";
import { expect, test } from "vite-plus/test";
import { pageText, textAddressOf } from "./pageText.ts";

const ADDRESS = "https://neuronnetwork.dev/docs/llm.html";

const textOf = (main: string) =>
  pageText(new JSDOM(`<nav>Menu</nav><main>${main}</main>`).window.document, ADDRESS);

test("only the page's own words are kept, with whole links and its address", () => {
  const text = textOf(
    `<h2>Speed<a class="anchor" href="#speed">#</a></h2>
     <p>See <a href="/docs/rollup.html">the chain</a>.</p><nav class="pager">Next</nav>`,
  );

  expect(text).toBe(`## Speed

See [the chain](https://neuronnetwork.dev/docs/rollup.html).

Source: https://neuronnetwork.dev/docs/llm.html
`);
});

test("a table keeps its columns, its empty cells and any bar in a cell", () => {
  const text = textOf(
    `<table><thead><tr><th>Build</th><th>Notes</th></tr></thead>
     <tbody><tr><td><code>sol_<wbr>infer</code></td><td></td></tr><tr><td>a | b</td><td>two</td></tr></tbody></table>`,
  );

  expect(text).toContain(`| Build | Notes |
| --- | --- |
| \`sol_infer\` |  |
| a \\| b | two |
`);
});

test("a table without headings gets an empty heading row, which Markdown needs", () => {
  expect(textOf("<table><tbody><tr><td>one</td><td>two</td></tr></tbody></table>")).toContain(
    "|  |  |\n| --- | --- |\n| one | two |\n",
  );
});

test.for([
  ["https://neuronnetwork.dev/docs/llm.html", "/docs/llm.md"],
  ["https://neuronnetwork.dev/docs/roadmap/", "/docs/roadmap/index.md"],
] as const)("the text of %s is at %s", ([address, expected]) => {
  expect(textAddressOf(address)).toBe(expected);
});
