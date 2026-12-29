import { act, fireEvent } from "@testing-library/react";
import { afterEach } from "vite-plus/test";
import { fakeDialogs } from "../../testing/fakeDialog.ts";
import { renderPage } from "../../testing/renderPage.tsx";
import { TerminalPage } from "../TerminalPage.tsx";
import { fakeStreams, settle } from "./fakeStreams.ts";
import { fakeTerminalServer } from "./fakeTerminal.ts";
import type { TerminalServerOptions } from "./fakeTerminal.ts";

type Options = TerminalServerOptions & {
  readonly search?: string;
  readonly local?: Readonly<Record<string, string>>;
  readonly tab?: Readonly<Record<string, string>>;
};

afterEach(() => {
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

export const find = (selector: string) => document.querySelector<HTMLElement>(selector);

export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

export const texts = (selector: string) => all(selector).map((node) => node.textContent);

export async function click(selector: string, index = 0): Promise<void> {
  const node = all(selector)[index];
  if (!node) throw new Error(`nothing to click at ${selector}`);
  await act(async () => void fireEvent.click(node));
  await settle();
}

export function box(): HTMLTextAreaElement {
  const node = document.querySelector("textarea");
  if (!node) throw new Error("there is no message box");
  return node;
}

export async function say(text: string): Promise<void> {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
  await settle();
}

function prepare({ search = "", local = {}, tab = {} }: Options): void {
  Element.prototype.scrollIntoView = () => {};
  fakeDialogs();
  history.replaceState(null, "", `/terminal/${search}`);
  Object.entries(local).forEach(([key, value]) => localStorage.setItem(key, value));
  Object.entries(tab).forEach(([key, value]) => sessionStorage.setItem(key, value));
}

export async function openTerminal(options: Options = {}) {
  prepare(options);
  const posts = fakeTerminalServer(options);
  const streams = fakeStreams();
  renderPage(<TerminalPage />);
  await settle();
  const posted = () => posts.map(({ body }) => body);
  const begin = async (text = "hello") => {
    await say(text);
    const now = { turn: 1, text, reply: "", state: "writing" };
    await streams.hear({ type: "hello", chat: "c1", turns: [], now });
  };
  return { ...streams, posts, posted, begin };
}
