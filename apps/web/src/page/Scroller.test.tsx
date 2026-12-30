import { act, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { boxesAreWide } from "../testing/sizes.ts";
import { Scroller } from "./Scroller.tsx";

const tabStop = () => screen.getByRole("table").getAttribute("tabindex");

test("a table wider than its box can be reached with the keyboard", () => {
  boxesAreWide(600, 300);

  render(<Scroller tag="table" />);

  expect(tabStop()).toBe("0");
});

test("a table that fits, give or take four pixels, is not a tab stop", () => {
  boxesAreWide(304, 300);

  render(<Scroller tag="table" />);

  expect(tabStop()).toBeNull();
});

test("a table stops being a tab stop once a wider window fits it", async () => {
  vi.useFakeTimers();
  boxesAreWide(600, 300);
  render(<Scroller tag="table" />);

  boxesAreWide(600, 900);
  window.dispatchEvent(new Event("resize"));
  await act(() => vi.advanceTimersByTimeAsync(150));

  expect(tabStop()).toBeNull();
});
