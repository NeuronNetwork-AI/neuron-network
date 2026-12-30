import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

const PLACES = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"];
const END = "\0";
const SLOWEST_MS = 30_000;
const BETWEEN_LOOKS_MS = 50;

export const CHROME = PLACES.find((place) => existsSync(place));

const aMoment = () => new Promise((resolve) => setTimeout(resolve, BETWEEN_LOOKS_MS));

function endAll(group: number): boolean {
  try {
    return process.kill(-group, "SIGKILL");
  } catch {
    return false;
  }
}

async function untilGone(group: number): Promise<void> {
  const from = Date.now();
  while (endAll(group)) {
    if (Date.now() - from > SLOWEST_MS) throw new Error("Chrome's helpers didn't end");
    await aMoment();
  }
}

type Reply = { readonly id?: number; readonly result?: any; readonly error?: { readonly message: string } };

class Wire {
  readonly #to: Writable;
  readonly #waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
  #sent = 0;
  #heard = "";

  constructor(to: Writable, from: Readable) {
    this.#to = to;
    from.setEncoding("utf8").on("data", (text: string) => this.#hear(text));
  }

  ask(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = ++this.#sent;
    this.#to.write(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }) + END);
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      setTimeout(() => reject(new Error(`Chrome didn't answer ${method}`)), SLOWEST_MS).unref();
    });
  }

  #hear(text: string): void {
    const messages = (this.#heard + text).split(END);
    this.#heard = messages.pop() ?? "";
    for (const message of messages) this.#settle(JSON.parse(message));
  }

  #settle({ id = 0, result, error }: Reply): void {
    const waiting = this.#waiting.get(id);
    this.#waiting.delete(id);
    if (error) waiting?.reject(new Error(error.message));
    else waiting?.resolve(result);
  }
}

export class Tab {
  readonly #wire: Wire;
  readonly target: string;
  readonly #session: string;

  constructor(wire: Wire, target: string, session: string) {
    this.#wire = wire;
    this.target = target;
    this.#session = session;
  }

  async goTo(url: string): Promise<void> {
    await this.#wire.ask("Page.navigate", { url }, this.#session);
  }

  async run(code: string): Promise<any> {
    const { result, exceptionDetails } = await this.#wire.ask("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true, userGesture: true }, this.#session);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  async address(): Promise<string> {
    const { targetInfo } = await this.#wire.ask("Target.getTargetInfo", { targetId: this.target });
    return targetInfo.url;
  }

  async until(code: string): Promise<any> {
    const from = Date.now();
    while (Date.now() - from < SLOWEST_MS) {
      const value = await this.run(code).catch(() => undefined);
      if (value) return value;
      await aMoment();
    }
    throw new Error(`Never came true at ${await this.address()}: ${code}`);
  }
}

export class Browser {
  readonly #wire: Wire;
  readonly #running: ChildProcess;
  readonly #profile: string;
  #added = "";

  constructor(running: ChildProcess, profile: string) {
    this.#wire = new Wire(running.stdio[3] as Writable, running.stdio[4] as Readable);
    this.#running = running;
    this.#profile = profile;
  }

  async close(): Promise<void> {
    const ended = new Promise((resolve) => this.#running.once("exit", resolve));
    this.#running.kill();
    await ended;
    await untilGone(this.#running.pid ?? 0);
    rmSync(this.#profile, { recursive: true, force: true });
  }

  async add(extension: string): Promise<void> {
    const { id } = await this.#wire.ask("Extensions.loadUnpacked", { path: extension });
    this.#added = `chrome-extension://${id}/`;
  }

  async closeAllBut({ target }: Tab): Promise<void> {
    const { targetInfos } = await this.#wire.ask("Target.getTargets");
    const pages = targetInfos.filter(({ type, targetId }: { type: string; targetId: string }) => type === "page" && targetId !== target);
    await Promise.all(pages.map(({ targetId }: { targetId: string }) => this.#wire.ask("Target.closeTarget", { targetId })));
  }

  async tab(): Promise<Tab> {
    const { targetId } = await this.#wire.ask("Target.createTarget", { url: "about:blank" });
    return this.#attach(targetId);
  }

  async extension(): Promise<Tab> {
    const isOurs = ({ type, url }: { type: string; url: string }) => type === "service_worker" && url.startsWith(this.#added);
    const from = Date.now();
    while (Date.now() - from < SLOWEST_MS) {
      const { targetInfos } = await this.#wire.ask("Target.getTargets");
      const ours = targetInfos.find(isOurs);
      if (ours) return this.#attach(ours.targetId);
      await aMoment();
    }
    throw new Error("The extension never started");
  }

  async #attach(targetId: string): Promise<Tab> {
    const { sessionId } = await this.#wire.ask("Target.attachToTarget", { targetId, flatten: true });
    return new Tab(this.#wire, targetId, sessionId);
  }
}

export function openBrowser(chrome: string): Browser {
  const profile = mkdtempSync(path.join(tmpdir(), "neuron-extension-"));
  const options = ["--headless=new", "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", "--no-first-run", "--no-sandbox", `--user-data-dir=${profile}`];
  return new Browser(spawn(chrome, options, { detached: true, stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }), profile);
}
