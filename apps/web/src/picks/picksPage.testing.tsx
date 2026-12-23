import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vite-plus/test";
import { announceWallets, fakeWallet } from "../testing/fakeWallet.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import type { StandardWallet } from "../wallet/standardWallet.ts";
import { PicksPage } from "./PicksPage.tsx";

export const OPEN = { size: 10, sheets: 3, picks: 30, wallets: 2 };

export function line(n: number, changes: object = {}) {
  const spoken = { who: "lily", name: "Lily", kind: "speech", question: `Question ${n}` };
  return { n, ...spoken, line: `Line number ${n}`, before: [], ...changes };
}

export function dealing(...lines: readonly object[]): FakeAnswer {
  return answer(200, { sheet: "s1", lines: lines.length ? lines : [line(1), line(2)] });
}

export const down: FakeAnswer = () => Promise.reject(new TypeError("down"));

export type Answers = {
  readonly info?: FakeAnswer;
  readonly deal?: FakeAnswer;
  readonly prepare?: FakeAnswer;
  readonly submit?: FakeAnswer;
};

export type Posted = { readonly posted: object[] };

function routeOf(body: object, answers: Required<Answers>): FakeAnswer {
  if ("message" in body) return answers.submit;
  return "picks" in body ? answers.prepare : answers.deal;
}

function parsed({ body }: RequestInit): object {
  if (typeof body !== "string") throw new Error("a post has a body");
  return JSON.parse(body);
}

function serve(given: Answers): object[] {
  const answers = {
    info: answer(200, { picks: OPEN }),
    deal: dealing(),
    prepare: answer(200, { sign: "ten picks" }),
    submit: answer(200, { ok: true, ...OPEN, sheets: 4 }),
    ...given,
  };
  const posted: object[] = [];
  vi.stubGlobal("fetch", async (url: string, request: RequestInit) => {
    if (url.endsWith("/rpc/info")) return answers.info();
    const body = parsed(request);
    posted.push(body);
    return routeOf(body, answers)();
  });
  return posted;
}

export type Opened = {
  readonly answers?: Answers;
  readonly wallets?: readonly StandardWallet[];
  readonly kept?: string | undefined;
};

export function openPicks({ answers = {}, wallets = [fakeWallet()], kept }: Opened = {}) {
  sessionStorage.clear();
  if (kept !== undefined) sessionStorage.setItem("picks:s1", kept);
  vi.stubGlobal("scrollBy", vi.fn());
  const posted = serve(answers);
  const services = renderPage(<PicksPage />);
  announceWallets(...wallets);
  return { posted, ...services };
}

export const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

export async function pressWhenOpen(): Promise<void> {
  const button = screen.getByRole("button", { name: "Connect wallet" });
  await waitFor(() => {
    if (button.hasAttribute("disabled")) throw new Error("picks are not open yet");
  });
  await userEvent.click(button);
}

export async function startReading(given: Opened = {}) {
  const page = openPicks(given);
  await pressWhenOpen();
  await screen.findByRole("heading", { name: /^(Line 1 of|Your ten picks)/ });
  return page;
}

export async function markAll(...marks: readonly string[]): Promise<void> {
  for (const mark of marks) await press(mark);
}
