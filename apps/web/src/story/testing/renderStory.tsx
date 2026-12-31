import { act, fireEvent, screen } from "@testing-library/react";
import { announceWallets, fakeWallet } from "../../testing/fakeWallet.ts";
import type { FakeWallet } from "../../testing/fakeWallet.ts";
import { renderPage } from "../../testing/renderPage.tsx";
import { StoryPage } from "../StoryPage.tsx";
import { say, stubFeed } from "./fakeFeed.ts";

export function renderStory(): void {
  stubFeed();
  renderPage(<StoryPage />);
}

export async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

export async function connectedStory(hello: object, wallet: FakeWallet = fakeWallet()) {
  renderStory();
  announceWallets(wallet);
  say(hello);
  fireEvent.click(screen.getByRole("button", { name: "Connect wallet" }));
  await settle();
}

export function press(name: string): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

export function type(label: string, value: string): void {
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
}

export const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? "";

export const textsOf = (selector: string) =>
  [...document.querySelectorAll(selector)].map((element) => element.textContent);
