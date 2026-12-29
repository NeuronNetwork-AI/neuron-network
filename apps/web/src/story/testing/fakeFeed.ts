import { act } from "@testing-library/react";
import { vi } from "vite-plus/test";

export class FakeFeed {
  static opened: FakeFeed[] = [];
  readyState = 1;
  onmessage: ((message: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeFeed.opened.push(this);
  }

  close(): void {
    this.readyState = 2;
  }
}

export function stubFeed(): void {
  FakeFeed.opened = [];
  vi.stubGlobal("EventSource", FakeFeed);
}

const latest = () => FakeFeed.opened.at(-1);

export function say(...events: readonly unknown[]): void {
  events.forEach((event) => {
    const data = typeof event === "string" ? event : JSON.stringify(event);
    act(() => latest()?.onmessage?.(new MessageEvent("message", { data })));
  });
}

export function drop(): void {
  act(() => latest()?.onerror?.());
}
