import { act } from "@testing-library/react";
import { vi } from "vite-plus/test";

export type FakeStreams = {
  readonly addresses: readonly string[];
  readonly hear: (event: unknown) => Promise<void>;
};

export const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

export function fakeStreams(): FakeStreams {
  const addresses: string[] = [];
  const opened: FakeSource[] = [];
  class FakeSource {
    static readonly CLOSED = 2;
    readonly readyState = 1;
    onmessage: ((message: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(address: string) {
      addresses.push(address);
      opened.push(this);
    }
    close() {}
  }
  vi.stubGlobal("EventSource", FakeSource);
  const hear = async (event: unknown) => {
    const data = typeof event === "string" ? event : JSON.stringify(event);
    await act(async () => opened.at(-1)?.onmessage?.({ data }));
    await settle();
  };
  return { addresses, hear };
}
