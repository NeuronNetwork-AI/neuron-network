import { expect, test } from "vite-plus/test";
import { withStylesInside } from "./inlineStyles.ts";

const PAGE = `<head>
    <link rel="stylesheet" crossorigin href="/assets/shared.css">
    <link rel="stylesheet" crossorigin href="/assets/page.css">
    <link rel="icon" href="/favicon.png">
  </head>`;

test("a page carries its styles in the order it asked for them, and asks for none", () => {
  const styles: Record<string, string> = {
    "assets/shared.css": "a{color:red}",
    "assets/page.css": 'b::after{content:"$&"}',
  };

  expect(withStylesInside(PAGE, (file) => styles[file] ?? "")).toBe(`<head>
    <link rel="icon" href="/favicon.png">
  <style>a{color:red}
b::after{content:"$&"}</style>
  </head>`);
});
