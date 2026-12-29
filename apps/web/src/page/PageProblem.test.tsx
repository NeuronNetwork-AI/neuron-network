import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { PageProblem } from "./PageProblem.tsx";

function Broken(): never {
  throw new Error("a reply nobody expected");
}

test("a page that fails while it is drawn says so and offers to load again", () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);

  render(
    <PageProblem>
      <Broken />
    </PageProblem>,
  );

  expect(screen.getByRole("alert").textContent).toContain("This page stopped working.");
  expect(screen.getByRole("button", { name: "Load it again" })).toBeTruthy();
});

test("a page that works is shown as it is", () => {
  render(<PageProblem>The page</PageProblem>);

  expect(screen.getByText("The page")).toBeTruthy();
});
