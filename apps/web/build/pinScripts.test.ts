import { expect, test } from "vite-plus/test";
import { withScriptsPinned } from "./pinScripts.ts";

const NOTHING = { imports: [], dynamicImports: [], styles: [] };
const SCRIPTS = new Map([
  ["page.js", { ...NOTHING, code: "a", imports: ["shared.js"], dynamicImports: ["late.js"] }],
  ["shared.js", { ...NOTHING, code: "b", imports: ["page.js"] }],
  ["late.js", { ...NOTHING, code: "c", styles: ["shared.css"] }],
  ["other.js", { ...NOTHING, code: "d" }],
]);
const PAGE = `<head>
    <script type="module" crossorigin src="/page.js"></script>
    <link rel="modulepreload" crossorigin href="/shared.js">
  </head>`;

test("a page names every script it can ever load, and the bytes of each", () => {
  expect(withScriptsPinned(PAGE, SCRIPTS)).toBe(`<head>
    <link rel="stylesheet" disabled href="/shared.css">
    <script type="importmap">{"integrity":{"/late.js":"sha256-Ln0sA6lQeuJl7PW1NWiFpTOTogKdJBOUmXJloaJa78Y=","/page.js":"sha256-ypeBEsobvcr6wjGzmiPcTaeG7/gUfE5yuYB3ha/uSLs=","/shared.js":"sha256-PiPoFgA5WUoziU9lZOGxNIu9egCI1CxKy3PurtWcAJ0="}}</script>
    <script type="module" crossorigin integrity="sha256-ypeBEsobvcr6wjGzmiPcTaeG7/gUfE5yuYB3ha/uSLs=" src="/page.js"></script>
    <link rel="modulepreload" crossorigin integrity="sha256-PiPoFgA5WUoziU9lZOGxNIu9egCI1CxKy3PurtWcAJ0=" href="/shared.js">
  </head>`);
});

test("a page that can't be pinned stops the build", () => {
  expect(() => withScriptsPinned("<head></head>", SCRIPTS)).toThrow("one module script");
  expect(() => withScriptsPinned(PAGE, new Map())).toThrow("page.js was not built");
});
