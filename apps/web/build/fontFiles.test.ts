import { expect, test } from "vite-plus/test";
import { fontFilesIn } from "./fontFiles.ts";

const face = (folder: string, weight: string) => `@font-face {
  font-family: 'Satoshi';
  src: url('//cdn.fontshare.com/wf/${folder}/A.woff2') format('woff2'),
       url('//cdn.fontshare.com/wf/${folder}/A.woff') format('woff');
  font-weight: ${weight};
}`;

test("each weight is paired with its own woff2 file", () => {
  expect(fontFilesIn(`${face("LIGHT", "300")}\n${face("BOLD", "700")}`)).toEqual([
    { weight: "300", address: "https://cdn.fontshare.com/wf/LIGHT/A.woff2" },
    { weight: "700", address: "https://cdn.fontshare.com/wf/BOLD/A.woff2" },
  ]);
});

test("a font from any other server is left out", () => {
  const elsewhere = face("LIGHT", "300").replaceAll("cdn.fontshare.com", "fonts.example");

  expect(fontFilesIn(elsewhere)).toEqual([]);
});
