import { vi } from "vite-plus/test";
import type { Environment, FeedHandlers, LoadFile } from "../environment.ts";

export type OpenedFeed = {
  readonly url: string;
  readonly handlers: FeedHandlers;
  isClosed: boolean;
  isGivenUp: boolean;
};

export function fakeFeeds() {
  const opened: OpenedFeed[] = [];
  const open = (url: string, handlers: FeedHandlers) => {
    const feed = { url, handlers, isClosed: false, isGivenUp: false };
    opened.push(feed);
    return { isClosed: () => feed.isGivenUp, close: () => void (feed.isClosed = true) };
  };
  const latest = (): OpenedFeed => {
    const feed = opened.at(-1);
    if (!feed) throw new Error("no feed was opened");
    return feed;
  };
  const tell = (event: object, id = "") => latest().handlers.message(JSON.stringify(event), id);
  return { opened, open, latest, tell };
}

const notFound: LoadFile = async () => new Response("", { status: 404 });

export function fakeEnvironment(parts: Partial<Environment> = {}): Environment {
  return {
    now: () => 0,
    requestFrame: () => 1,
    cancelFrame: () => undefined,
    random: () => 0.5,
    load: notFound,
    openFeed: null,
    ...parts,
  };
}

export function withoutWebGl(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
}
