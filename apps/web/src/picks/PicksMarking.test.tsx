import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { dealing, line, markAll, openPicks, press } from "./picksPage.testing.tsx";
import { pressWhenOpen, startReading } from "./picksPage.testing.tsx";

const heading = (name: string) => screen.getByRole("heading", { name });
const rowNames = () =>
  screen.getAllByRole("button", { name: /Change it/ }).map((row) => row.ariaLabel);
const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

test("a line is shown with what the model was asked and the lines before it", async () => {
  const before = [line(0, { who: "ben", name: "Ben", line: "Hello?" })];
  const first = line(1, { question: "What does Lily say?", exact: "Hi, Ben.", before });

  await startReading({ answers: { deal: dealing(first) } });

  expect(screen.getByText("What does Lily say?")).toBeTruthy();
  expect(screen.getByText('"Hello?"')).toBeTruthy();
  expect(screen.getByText('"Line number 1"')).toBeTruthy();
  expect(screen.getByText("Hi, Ben.")).toBeTruthy();
});

test("narration is shown under the narrator without quote marks", async () => {
  const night = line(1, { who: "narrator", kind: "narration", line: "Night fell." });

  await startReading({ answers: { deal: dealing(night) } });

  expect(screen.getByText("Narrator")).toBeTruthy();
  expect(screen.getByText("Night fell.")).toBeTruthy();
});

test("a pick moves on to the next line, and its heading takes the focus", async () => {
  await startReading();

  await press("Good");

  expect(heading("Line 2 of 2")).toBe(document.activeElement);
  expect(screen.getByText('"Line number 2"')).toBeTruthy();
});

test("a panel that starts above the screen is scrolled back into view", async () => {
  await startReading();

  expect(window.scrollBy).toHaveBeenLastCalledWith({ top: -84, behavior: "auto" });
});

test("going back a line shows the pick already made on it", async () => {
  await startReading();
  await press("Not good");

  await press("Back a line");

  expect(heading("Line 1 of 2")).toBeTruthy();
  expect([pressed("Good"), pressed("Not good")]).toEqual(["false", "true"]);
  expect(screen.getByRole("button", { name: "Back a line" }).hasAttribute("disabled")).toBe(true);
});

test("the last pick brings up all the picks", async () => {
  await startReading();

  await markAll("Good", "Not sure");

  expect(heading("Your ten picks")).toBe(document.activeElement);
  expect(rowNames()).toEqual(["Line 1, Good. Change it.", "Line 2, Not sure. Change it."]);
});

test("a line picked from the list can be changed", async () => {
  await startReading();
  await markAll("Good", "Good");

  await press("Line 1, Good. Change it.");
  await press("Not good");

  expect(rowNames()).toEqual(["Line 1, Not good. Change it.", "Line 2, Good. Change it."]);
});

test("with every line marked, the list can be opened from a line", async () => {
  await startReading();
  await markAll("Good", "Good");
  await press("Line 2, Good. Change it.");

  await press("See all ten picks");

  expect(heading("Your ten picks")).toBeTruthy();
});

test("a pick on a line moves forward to the next line without one", async () => {
  await startReading({ answers: { deal: dealing(line(1), line(2), line(3)) } });
  await press("Good");
  await press("Back a line");

  await press("Not good");

  expect(heading("Line 2 of 3")).toBeTruthy();
});

test("picks kept from before a reload are still marked", async () => {
  await startReading({ kept: '["good","not sure"]' });

  expect(rowNames()).toEqual(["Line 1, Good. Change it.", "Line 2, Not sure. Change it."]);
});

test("a reload with some lines marked opens the first one without a pick", async () => {
  openPicks({ kept: '["good"]' });

  await pressWhenOpen();

  expect(await screen.findByRole("heading", { name: "Line 2 of 2" })).toBeTruthy();
});

test.for([
  ["kept picks that aren't picks", '["great","toString"]'],
  ["kept picks for more lines than were dealt", '["good","good","good"]'],
  ["kept picks that aren't JSON", "not json"],
  ["kept picks that aren't a list", '{"0":"good"}'],
])("%s are dropped", async ([, kept]) => {
  await startReading({ kept });

  expect(heading("Line 1 of 2")).toBeTruthy();
  expect([pressed("Good"), pressed("Not good"), pressed("Not sure")]).toEqual([
    "false",
    "false",
    "false",
  ]);
});
