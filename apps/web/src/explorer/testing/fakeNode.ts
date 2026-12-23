import { readFileSync } from "node:fs";
import path from "node:path";

export const OLD_EXPLORER = path.join(import.meta.dirname, "../../../../site/explorer");

export type Methods = Readonly<Record<string, unknown>>;

export type NodeScript = { readonly methods: Methods; readonly info?: unknown };

type Asked = { readonly id: number; readonly method: string; readonly params: unknown[] };

export const reply = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

function answer(methods: Methods, { id, method, params }: Asked) {
  const known = methods[method];
  if (known === undefined) return { id, error: { code: -32601, message: "Method not found" } };
  const got: unknown = typeof known === "function" ? known(params) : known;
  const failed = typeof got === "object" && got !== null && "error" in got;
  return failed ? { id, error: got.error } : { id, result: got };
}

export function fakeNode({ methods, info }: NodeScript) {
  return async (url: string, request: RequestInit = {}): Promise<Response> => {
    if (url.startsWith("idl/"))
      return reply(200, readFileSync(path.join(OLD_EXPLORER, url), "utf8"));
    if (url.endsWith("/info")) return info ? reply(200, info) : reply(404, {});
    if (typeof request.body !== "string") return reply(404, {});
    const asked: Asked[] = [JSON.parse(request.body)].flat();
    return reply(
      200,
      asked.map((call) => answer(methods, call)),
    );
  };
}
