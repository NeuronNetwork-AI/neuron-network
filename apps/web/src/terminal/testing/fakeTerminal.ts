import { vi } from "vite-plus/test";
import { answer } from "../../testing/renderPage.tsx";
import type { FakeAnswer } from "../../testing/renderPage.tsx";

export const FREE = { id: "smol", name: "SmolLM2", line: "A small model." };
export const BIGGER = { id: "qwen", name: "Qwen", line: "A bigger model." };
export const HELD = { id: "big", name: "Qwen3 4B", line: "4 billion.", holders: true };

export type TerminalServerOptions = {
  readonly models?: readonly object[];
  readonly info?: unknown;
  readonly status?: FakeAnswer;
  readonly posts?: readonly FakeAnswer[];
  readonly holder?: readonly FakeAnswer[];
};

export type Post = {
  readonly address: string;
  readonly body: unknown;
};

const taken = answer(200, { chat: "c1", turn: 1 });

function inTurn(answers: readonly FakeAnswer[]): FakeAnswer {
  let asked = 0;
  return () => {
    const next = answers[Math.min(asked, answers.length - 1)] ?? taken;
    asked += 1;
    return next();
  };
}

function routes(options: TerminalServerOptions) {
  const { models = [FREE, BIGGER], info = { turns: [] } } = options;
  return {
    status: options.status ?? answer(200, { models, textMax: 500 }),
    info: answer(200, info),
    message: inTurn(options.posts ?? [taken]),
    holder: inTurn(options.holder ?? [answer(404, {})]),
  };
}

export function fakeTerminalServer(options: TerminalServerOptions): Post[] {
  const posts: Post[] = [];
  const { status, info, message, holder } = routes(options);
  vi.stubGlobal("fetch", async (address: string, request: RequestInit) => {
    const { pathname } = new URL(address, "http://page.test");
    if (request.method !== "POST") return pathname === "/rpc/info" ? info() : status();
    const body: unknown = JSON.parse(typeof request.body === "string" ? request.body : "null");
    posts.push({ address, body });
    return pathname === "/feed/holder" ? holder() : message();
  });
  return posts;
}
