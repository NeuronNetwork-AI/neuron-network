import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import type { StandardWallet } from "../wallet/standardWallet.ts";
import { ProfilePage } from "./ProfilePage.tsx";

export const OTHER_ADDRESS = "9aBcBBBBBBBBBBBBBBBBBBBBBBBBBBBB7xYz";

export function record(changes: object = {}) {
  return {
    wallet: WALLET_ADDRESS,
    name: "Sam",
    since: "2026-12-01T12:00:00Z",
    character: { name: "Mia", about: "a shy cat", trait: "shy", type: "cat", love: "the moon" },
    visit: { state: "idle", again: 0 },
    visits: 0,
    said: 0,
    lines: [],
    questions: { asked: 0, answered: 0, recent: [] },
    picks: { sheets: 0, marked: 0 },
    ...changes,
  };
}

type Opening = {
  readonly search?: string;
  readonly reads?: readonly FakeAnswer[];
  readonly posts?: readonly FakeAnswer[];
  readonly wallets?: readonly StandardWallet[];
};

export type Asked = {
  readonly reads: string[];
  readonly posted: unknown[];
};

function serve({ reads = [answer(200, record())], posts = [] }: Opening): Asked {
  const asked: Asked = { reads: [], posted: [] };
  vi.stubGlobal("fetch", async (url: string, request: RequestInit) => {
    if (request.method === "POST") {
      asked.posted.push(typeof request.body === "string" ? JSON.parse(request.body) : null);
      return (posts[asked.posted.length - 1] ?? answer(500, {}))();
    }
    asked.reads.push(url);
    return (reads[Math.min(asked.reads.length, reads.length) - 1] ?? answer(500, {}))();
  });
  return asked;
}

export function openProfile(opening: Opening = {}) {
  window.history.replaceState(null, "", `/profile/${opening.search ?? ""}`);
  document.title = "Profile · Neuron Network";
  const asked = serve(opening);
  const services = renderPage(<ProfilePage />);
  announceWallets(...(opening.wallets ?? []));
  return { ...asked, session: services.wallet };
}

export function openTheirs(changes: object = {}) {
  const reads = [answer(200, record(changes))];
  return openProfile({ search: `?wallet=${WALLET_ADDRESS}`, reads });
}

export async function connectHere(): Promise<void> {
  await userEvent.click(await screen.findByRole("button", { name: "Connect wallet" }));
}

export async function openOwn(opening: Opening = {}) {
  const page = openProfile({ wallets: [fakeWallet()], ...opening });
  await connectHere();
  await screen.findByRole("heading", { name: "Sam" });
  return page;
}

export function isShown(text: string): boolean {
  const found = screen.queryByText(text);
  return found !== null && found.closest("[hidden]") === null;
}

export const headings = () => screen.getAllByRole("heading").map((heading) => heading.textContent);
