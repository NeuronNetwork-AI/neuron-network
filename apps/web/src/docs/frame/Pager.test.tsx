import { render, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { Pager } from "./Pager.tsx";

test.for([
  [
    "the first docs page offers only the next one",
    "/docs/roadmap/",
    [["NextWhat runs where", "/docs/what-runs-where/"]],
  ],
  [
    "the pager crosses from a page in a folder to a flat page",
    "/docs/how-it-works/",
    [
      ["PreviousWhat runs where", "/docs/what-runs-where/"],
      ["NextOverview", "/docs/"],
    ],
  ],
  [
    "the pager crosses from a flat page back to a page in a folder",
    "/docs/",
    [
      ["PreviousHow it works", "/docs/how-it-works/"],
      ["NextQuickstart", "/docs/quickstart.html"],
    ],
  ],
  [
    "the last docs page offers only the previous one",
    "/docs/security.html",
    [["PreviousNeuron Network (the rollup)", "/docs/rollup.html"]],
  ],
] as const)("%s", ([, path, expected]) => {
  render(<Pager path={path} />);

  const offered = screen.getAllByRole("link");

  expect(offered.map((link) => [link.textContent, link.getAttribute("href")])).toEqual(expected);
});
