// Renders docs/readme/architecture.html to docs/readme/architecture.png, the diagram in the
// root README: twice its size in pixels, with the corners outside the card left transparent.
//
//   node docs/readme/render.mts
//
// Needs Google Chrome (set CHROME to its path if it is not in the usual place), Node 22.18+ and a
// network connection (Satoshi loads from Fontshare, as on the site).
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
type Waiting = { res: (result: unknown) => void; rej: (error: Error) => void };

const TYPES: Readonly<Record<string, string>> = { ".html": "text/html", ".woff2": "font/woff2", ".css": "text/css", ".js": "text/javascript" };

// Serve the repo on a local port, so the page's fonts load as they would from a site.
const server = createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(String(req.url), "http://x").pathname));
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/docs/readme/architecture.html`;

const profile = mkdtempSync(path.join(os.tmpdir(), "neuron-readme-"));
const chrome = spawn(CHROME, ["--headless=new", "--hide-scrollbars", "--no-first-run",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise<string>((res, rej) => {
  let e = ""; const to = setTimeout(() => rej(new Error("Chrome didn't start\n" + e)), 15000);
  chrome.stderr.on("data", (d) => { e += d; const m = e.match(/DevTools listening on (ws:\/\/\S+)/); if (m?.[1]) { clearTimeout(to); res(m[1]); } });
});
const ws = new WebSocket(wsUrl);
await new Promise<unknown>((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pending = new Map<number, Waiting>();
ws.onmessage = (m) => { const x = JSON.parse(m.data); const p = x.id && pending.get(x.id); if (p) { pending.delete(x.id); x.error ? p.rej(new Error(x.error.message)) : p.res(x.result); } };
const send = <Result = unknown,>(method: string, params: object = {}, sessionId?: string) => new Promise<Result>((res, rej) => { const n = ++id; pending.set(n, { res: (result) => res(result as Result), rej }); ws.send(JSON.stringify({ id: n, method, params, ...(sessionId && { sessionId }) })); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

try {
  const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
  const { sessionId: s } = await send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1400, deviceScaleFactor: 2, mobile: false }, s);
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, s);
  await send("Page.enable", {}, s);
  await send("Page.navigate", { url }, s);

  const evaluate = async <Value = unknown,>(expression: string) => (await send<{ result: { value: Value } }>("Runtime.evaluate", { expression, returnByValue: true }, s)).result.value;
  for (let i = 0; ; i++) {
    if (await evaluate(`document.body && document.body.dataset.ready === "1"`)) break;
    if (i > 150) throw new Error("the page never finished laying out (are the fonts reachable?)");
    await sleep(100);
  }
  const fonts = await evaluate<string[]>(`[...document.fonts].filter(f => f.status === "loaded").map(f => f.family + " " + f.weight)`);
  if (!fonts.some((f) => f.startsWith("Satoshi")) || !fonts.some((f) => f.includes("JetBrains"))) {
    throw new Error("a brand font didn't load: " + JSON.stringify(fonts));
  }
  const r = await evaluate<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.getElementById("card").getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: Math.ceil(r.height) }; })()`);
  const shot = await send<{ data: string }>("Page.captureScreenshot", { format: "png", clip: { ...r, scale: 1 }, captureBeyondViewport: true }, s);
  const out = path.join(here, "architecture.png");
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log(`${path.relative(root, out)}: ${r.width * 2} x ${r.height * 2} px, fonts ${fonts.join(", ")}`);
} finally {
  ws.close(); chrome.kill(); server.close();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
