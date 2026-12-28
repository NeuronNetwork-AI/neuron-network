import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vite-plus/test";
import { WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { openOwn, openTheirs, record } from "./openProfile.tsx";
import { answer } from "../testing/renderPage.tsx";

const HOSTILE = '<img src=x onerror="alert(1)">';

const visitLine = (day: number) => ({
  who: "Mia",
  line: `visit ${day}`,
  at: `2026-12-0${day}T12:00:00Z`,
});

const textsOf = (role: string) => screen.getAllByRole(role).map((item) => item.textContent);
const images = () => document.querySelectorAll("main img");

test("only the three newest visits are listed, newest first", async () => {
  openTheirs({ lines: [1, 2, 3, 4].map(visitLine) });

  await screen.findByRole("heading", { name: "In the story" });

  expect(screen.getAllByText(/^visit \d$/).map((line) => line.textContent)).toEqual([
    "visit 4",
    "visit 3",
    "visit 2",
  ]);
});

test("a count of one is written in the singular and a large one with commas", async () => {
  openTheirs({ visits: 1, picks: { marked: 1200 } });

  await screen.findByText("visit to the story");

  expect(screen.getByText("1,200").nextElementSibling?.textContent).toBe("lines marked");
});

test("questions are listed newest first with who answered", async () => {
  const recent = [
    { to: "lily", text: "Why?", line: "Because." },
    { to: "narrator", text: "Rain", line: "It rained." },
  ];
  openTheirs({ questions: { asked: 2, recent } });

  await screen.findByRole("heading", { name: "Questions for the cast" });

  expect(textsOf("listitem").slice(0, 2)).toEqual([
    "Told the narrator “Rain”The narrator wrote, “It rained.”",
    "Asked Lily “Why?”Lily said, “Because.”",
  ]);
});

test("the reader's latest visit can be shared on X", async () => {
  const share = { path: "/feed/share/abc/7", text: "Meet Mia." };
  await openOwn({
    reads: [answer(200, record({ share, lines: [visitLine(1)] }))],
  });

  const link = screen.getByRole("link", { name: "Share on X" });

  expect(link.getAttribute("href")).toBe(
    "https://x.com/intent/post?text=Meet%20Mia.&url=http%3A%2F%2F127.0.0.1%3A4174%2Ffeed%2Fshare%2Fabc%2F7",
  );
});

test("the link to a visit is copied, and the button says so", async () => {
  const user = userEvent.setup();
  const share = { path: "/feed/share/abc/7", text: "Meet Mia." };
  await openOwn({
    reads: [answer(200, record({ share, lines: [visitLine(1)] }))],
  });

  await user.click(screen.getByRole("button", { name: "Copy link" }));

  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe("http://127.0.0.1:4174/feed/share/abc/7");
});

test("another reader's visit offers no sharing", async () => {
  openTheirs({ share: { path: "/feed/share/abc/7", text: "" }, lines: [visitLine(1)] });

  await screen.findByRole("heading", { name: "In the story" });

  expect(screen.queryByRole("link", { name: "Share on X" })).toBeNull();
});

test("the wallet's whole address is copied", async () => {
  const user = userEvent.setup();
  openTheirs();

  await user.click(await screen.findByText("Copy", { selector: "main button" }));

  expect(await navigator.clipboard.readText()).toBe(WALLET_ADDRESS);
});

test("a copy the browser refuses says so", async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("refused"));
  openTheirs();

  await user.click(await screen.findByText("Copy", { selector: "main button" }));

  expect(await screen.findByText("Select and copy")).toBeTruthy();
});

test("markup in a profile's name is shown as text", async () => {
  openTheirs({ name: HOSTILE });

  expect(await screen.findByRole("heading", { name: HOSTILE })).toBeTruthy();
  await waitFor(() => expect(document.title).toBe(`${HOSTILE} · Neuron Network`));
  expect(images()).toHaveLength(0);
});

test("markup in a character, a line and a question is shown as text", async () => {
  openTheirs({
    character: { name: HOSTILE, about: HOSTILE, trait: "shy", type: "cat", love: "rain" },
    lines: [{ who: HOSTILE, line: HOSTILE, at: null }],
    questions: { asked: 1, recent: [{ to: HOSTILE, text: HOSTILE, line: HOSTILE }] },
  });

  await screen.findByRole("heading", { name: "Sam" });

  expect(document.querySelector("main")?.textContent).toContain(
    `Asked ${HOSTILE} “${HOSTILE}”${HOSTILE} said, “${HOSTILE}”`,
  );
  expect(images()).toHaveLength(0);
});
