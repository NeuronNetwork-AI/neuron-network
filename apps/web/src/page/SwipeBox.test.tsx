import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { boxesAreWide } from "../testing/sizes.ts";
import { SwipeBox } from "./SwipeBox.tsx";

const hint = () => screen.getByText("Swipe to see the rest →");

function openFigure(): void {
  render(<SwipeBox kind="diagram">a wide figure</SwipeBox>);
}

test("a figure wider than its box says to swipe", () => {
  boxesAreWide(600, 300);

  openFigure();

  expect(hint().hidden).toBe(false);
});

test("a figure that fits says nothing", () => {
  boxesAreWide(300, 300);

  openFigure();

  expect(hint().hidden).toBe(true);
});

test("the line goes once the reader has swiped, and a resize does not bring it back", async () => {
  vi.useFakeTimers();
  boxesAreWide(600, 300);
  openFigure();

  fireEvent.scroll(screen.getByText("a wide figure"));
  window.dispatchEvent(new Event("resize"));
  await act(() => vi.advanceTimersByTimeAsync(150));

  expect(hint().hidden).toBe(true);
});
