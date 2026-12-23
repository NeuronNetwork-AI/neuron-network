import { screen } from "@testing-library/react";
import { vi } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { ExplorerPage } from "../ExplorerPage.tsx";
import { reply } from "./fakeNode.ts";

type Answering = (url: string, request?: RequestInit) => Promise<Response>;

export const down: Answering = () => Promise.reject(new TypeError("down"));

export function openExplorer(address: string, fetch: Answering) {
  history.replaceState(null, "", `/explorer/${address}`);
  sessionStorage.clear();
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("fetch", (url: string, request?: RequestInit) =>
    url.startsWith("/") ? Promise.resolve(reply(404, {})) : fetch(url, request),
  );
  renderPage(<ExplorerPage />);
  return { view: () => screen.getByRole("main") };
}

export const imagesIn = (element: HTMLElement) => element.querySelectorAll("img").length;

export const OTHER_NETWORK = "http://127.0.0.1:8899";

export function rememberOtherNetwork(): void {
  localStorage.setItem("neuron-explorer-endpoint", OTHER_NETWORK);
}
