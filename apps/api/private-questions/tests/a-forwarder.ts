import http from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";

export type Passed = { readonly sent: Buffer; readonly answered: Buffer; readonly kind: string };

export async function aForwarder(t: TestContext, site: string): Promise<{ url: string; passed: Passed[] }> {
  const passed: Passed[] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const sent = Buffer.concat(chunks);
    const answer = await fetch(`${site}/feed/private/forwarded`, { method: "POST", headers: { "content-type": "message/ohttp-req" }, body: sent });
    const answered = Buffer.from(await answer.arrayBuffer());
    const kind = answer.headers.get("content-type") ?? "";
    passed.push({ sent, answered, kind });
    res.writeHead(answer.status, { "content-type": kind }).end(answered);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, passed };
}
