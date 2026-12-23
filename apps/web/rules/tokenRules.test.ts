import { expect, test } from "vite-plus/test";
import { rawValuesIn } from "./tokenRules.ts";

test("values taken from the tokens have no problem", () => {
  const css = `.a {
  padding: var(--space-2) 0;
  margin: 0 auto;
  font: 500 var(--text-sm)/1.4 var(--font-mono);
  font-size: 0.9em;
  border-radius: 50%;
  border: 1px solid var(--color-border);
  color: transparent;
}
@media (--phone) {
}
`;
  expect(rawValuesIn(css)).toEqual([]);
});

test("a raw colour is reported with its line", () => {
  expect(rawValuesIn(".a {\n  color: #ff00aa;\n}\n")).toEqual([
    "line 2 has a raw colour, use a --color token",
  ]);
  expect(rawValuesIn(".a {\n  background: rgba(1, 2, 3, 0.5);\n}\n")).toEqual([
    "line 2 has a raw colour, use a --color token",
  ]);
});

test("raw spacing is reported, in padding, margin and gap", () => {
  const expected = ["line 1 has raw spacing, use a --space token"];
  expect(rawValuesIn("  padding: 14px 0;")).toEqual(expected);
  expect(rawValuesIn("  margin-top: -2rem;")).toEqual(expected);
  expect(rawValuesIn("  row-gap: 10px;")).toEqual(expected);
});

test("a raw text size is reported, alone and inside font", () => {
  const expected = ["line 1 has a raw text size, use a --text token"];
  expect(rawValuesIn("  font-size: 15px;")).toEqual(expected);
  expect(rawValuesIn("  font: 500 0.9rem/1.4 var(--font-sans);")).toEqual(expected);
  expect(rawValuesIn("  font-size: clamp(20px, 4vw, 40px);")).toEqual(expected);
});

test("a raw corner is reported", () => {
  expect(rawValuesIn("  border-radius: 10px;")).toEqual([
    "line 1 has a raw corner, use a --radius token",
  ]);
});

test("a screen size written out is reported", () => {
  expect(rawValuesIn("@media (max-width: 720px) {")).toEqual([
    "line 1 has a raw screen size, use a name from tokens/media.css",
  ]);
  expect(rawValuesIn("@media (width < 40rem) {")).toEqual([
    "line 1 has a raw screen size, use a name from tokens/media.css",
  ]);
});
