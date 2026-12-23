import { vi } from "vite-plus/test";
import type { FakeAnswer } from "./renderPage.tsx";

export function serverRoutes(routes: Readonly<Record<string, FakeAnswer>>): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const [path = ""] = url.replace("http://127.0.0.1:4174", "").split("?");
    const next = routes[path];
    return next ? next() : new Response("{}", { status: 404 });
  });
  return asked;
}
