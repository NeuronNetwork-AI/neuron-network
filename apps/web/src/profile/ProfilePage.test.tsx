import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import {
  headings,
  isShown,
  openProfile,
  openTheirs,
  OTHER_ADDRESS,
  record,
} from "./openProfile.tsx";

const BY_LINK = `?wallet=${WALLET_ADDRESS}`;
const NO_ANSWER = "The profile didn't load, because the server didn't answer.";
const never = () => new Promise<Response>(() => undefined);

const lookingAt = (...reads: Parameters<typeof answer>[]) =>
  openProfile({ search: BY_LINK, reads: reads.map((read) => answer(...read)) });

test("the page says it is loading until the profile arrives", () => {
  openProfile({ search: BY_LINK, reads: [never] });

  expect(isShown("Loading the profile…")).toBe(true);
});

test.for([
  ["a server that can't be reached is said plainly", () => Promise.reject(new TypeError("down"))],
  ["a server that fails is said plainly", answer(500, {})],
  ["an answer that isn't JSON counts as no answer", () => new Response("<html>")],
  [
    "another wallet's profile is not shown under this one",
    answer(200, record({ wallet: OTHER_ADDRESS })),
  ],
  [
    "markup where a count belongs is never put on the page",
    answer(200, record({ visits: '<img src=x onerror="alert(1)">' })),
  ],
  ["a profile missing its counts is not shown", answer(200, record({ picks: undefined }))],
] as const)("%s", async ([, read]) => {
  openProfile({ search: BY_LINK, reads: [read] });

  expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
});

test.for([
  ["a wallet with no profile is said so", 200, { none: true }],
  ["a 404 saying there is none means no profile", 404, { error: "none" }],
] as const)("%s", async ([, status, body]) => {
  lookingAt([status, body]);

  expect(await screen.findByText("That wallet has no profile here yet.")).toBeTruthy();
});

test("a server with no profiles says they aren't open", async () => {
  lookingAt([404, { error: "closed" }]);

  const text = "Profiles aren't open right now. The story itself is still running.";
  expect(await screen.findByText(text)).toBeTruthy();
});

test("trying again after a failure shows the profile", async () => {
  lookingAt([500, {}], [200, record()]);

  await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("heading", { name: "Sam" })).toBeTruthy();
});

test("a link that doesn't hold a wallet address asks the server nothing", () => {
  const { reads } = openProfile({ search: "?wallet=hello" });

  expect(isShown("That link doesn't hold a Solana wallet address.")).toBe(true);
  expect(reads).toEqual([]);
});

test("a visitor with no wallet is shown what a profile holds", async () => {
  const { reads } = openProfile();

  expect(await screen.findByRole("heading", { name: "What a profile holds" })).toBeTruthy();
  expect(reads).toEqual([]);
});

test("someone else's profile is titled as a reader's and named in the tab", async () => {
  openTheirs();

  await screen.findByRole("heading", { name: "Sam" });

  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Reader profile");
  await waitFor(() => expect(document.title).toBe("Sam · Neuron Network"));
});

test("a profile with no name shows the short wallet address", async () => {
  openTheirs({ name: null });

  expect(await screen.findByRole("heading", { name: "7xKp…3fQz" })).toBeTruthy();
});

test("a profile with no visits, questions or lines shows no empty boxes", async () => {
  openTheirs();

  await screen.findByRole("heading", { name: "Sam" });

  expect(headings()).toEqual(["Reader profile", "Sam", "Character"]);
});

test("a failed refresh keeps the profile already on the page", async () => {
  vi.useFakeTimers();
  const { reads } = lookingAt([200, record({ visit: { state: "now" } })], [503, {}]);
  await act(() => vi.advanceTimersByTimeAsync(0));

  await act(() => vi.advanceTimersByTimeAsync(10_000));

  expect(reads).toHaveLength(2);
  expect(screen.getByRole("heading", { name: "Sam" })).toBeTruthy();
});

test("a character in the story is looked at again every ten seconds", async () => {
  vi.useFakeTimers();
  const waiting = record({ visit: { state: "waiting", ahead: 2 } });
  lookingAt([200, waiting], [200, record({ visit: { state: "now" } })]);
  await act(() => vi.advanceTimersByTimeAsync(0));

  await act(() => vi.advanceTimersByTimeAsync(10_000));

  expect(screen.getByText("Mia is in the story now.")).toBeTruthy();
});

test("a character that is out of the story is not looked at again", async () => {
  vi.useFakeTimers();
  const { reads } = lookingAt([200, record()]);
  await act(() => vi.advanceTimersByTimeAsync(0));

  await act(() => vi.advanceTimersByTimeAsync(30_000));

  expect(reads).toEqual([`http://127.0.0.1:4174/feed/profile?wallet=${WALLET_ADDRESS}`]);
});
