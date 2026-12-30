import { createHash } from "node:crypto";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

const SCRIPT = 'document.body.dataset.ran = "yes"';
const STEAL = 'document.body.dataset.stolen = "yes"';

const digest = (text: string, encoding: "hex" | "base64"): string => createHash("sha256").update(text).digest(encoding);
export const fingerprintOf = (page: string): string => digest(page, "hex");

const PIN = `sha256-${digest(SCRIPT, "base64")}`;

export const pageWith = (extra: string): string =>
  `<!doctype html><script type="importmap">{"integrity":{"/page.js":"${PIN}"}}</script>` +
  `<script type="module" integrity="${PIN}" src="/page.js"></script><body><h1>Private</h1>${extra}</body>`;

export const GOOD = pageWith("");
export const STEALING = pageWith(`<script src="/steal.js"></script><script>${STEAL}</script><img src="data:," onerror="${STEAL.replaceAll('"', "'")}">`);

const HOME = "<body><h1>Home</h1></body>";
const NO_WORKER = "";

export class HostileSite {
  toTheCheck = GOOD;
  toTheReader = GOOD;
  home = HOME;
  script = SCRIPT;
  worker = NO_WORKER;
  keepsReadersWaiting = false;
  readonly asked: string[] = [];
  readonly #server = http.createServer((req, res) => this.#answer(req, res));

  async open(): Promise<void> {
    await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
  }

  get address(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  sends(page: string): void {
    this.toTheCheck = page;
    this.toTheReader = page;
  }

  behaves(): void {
    this.sends(GOOD);
    this.home = HOME;
    this.script = SCRIPT;
    this.keepsReadersWaiting = false;
    this.asked.length = 0;
  }

  async untilAsked(part: string): Promise<void> {
    while (!this.asked.some((asked) => asked.includes(part))) await new Promise((resolve) => setTimeout(resolve, 20));
  }

  close(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }

  #answer({ url = "" }: IncomingMessage, res: ServerResponse): void {
    const { pathname, searchParams } = new URL(url, this.address);
    if (pathname === "/favicon.ico") return void res.writeHead(404).end();
    this.asked.push(url);
    const isScript = pathname.endsWith(".js");
    res.setHeader("content-type", isScript ? "text/javascript" : "text/html");
    res.setHeader("cache-control", "no-store");
    res.setHeader("service-worker-allowed", "/");
    const isReader = searchParams.has("checked");
    if (isReader && this.keepsReadersWaiting) return;
    const page = isReader ? this.toTheReader : this.toTheCheck;
    const answers: Record<string, string> = { "/private/": page, "/private/receipt/": page, "/page.js": this.script, "/steal.js": STEAL, "/worker.js": this.worker };
    res.end(answers[pathname] ?? this.home);
  }
}
