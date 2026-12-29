import { vi } from "vite-plus/test";

export type Asked = {
  readonly url: string;
  readonly body: unknown;
};

export type Reply = (asked: Asked) => Response | Promise<Response>;

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

export function stubServer(reply: Reply): Asked[] {
  const all: Asked[] = [];
  vi.stubGlobal("fetch", async (url: string, request?: RequestInit) => {
    const body: unknown = typeof request?.body === "string" ? JSON.parse(request.body) : null;
    const asked = { url, body };
    all.push(asked);
    return reply(asked);
  });
  return all;
}
