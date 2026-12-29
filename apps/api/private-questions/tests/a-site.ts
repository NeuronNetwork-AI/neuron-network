import http from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import type { PrivateParts } from "../routes.ts";
import { privateQuestionRoutes } from "../routes.ts";

export type Site = { readonly url: string; readonly logged: string[] };

export async function aSite(t: TestContext, parts: PrivateParts): Promise<Site> {
  const logged: string[] = [];
  const api = createApi({ features: [privateQuestionRoutes(parts)], log: (line) => logged.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, logged };
}
