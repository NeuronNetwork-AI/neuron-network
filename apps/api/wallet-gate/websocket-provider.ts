import type { BalanceProvider, Connection, Handlers } from "./balance-feed.ts";
import { type Fetch, fieldOf } from "./outside.ts";
import { type ReadBalance, readBalance } from "./solana-balance.ts";
import { watchedAccounts } from "./token-accounts.ts";

const SUBSCRIBE_TRIES = 3;

type Socket = Pick<WebSocket, "send" | "close" | "onopen" | "onmessage" | "onclose" | "onerror">;

export type SocketProviderOptions = {
  name: string;
  rpc: string;
  ws: string;
  mint: string;
  WebSocketImpl?: new (url: string) => Socket;
  fetch?: Fetch;
  openMs?: number;
  retryMs?: number;
  answerMs?: number;
};

type Settings = Required<Pick<SocketProviderOptions, "rpc" | "mint" | "fetch" | "retryMs" | "answerMs">>;

const numberIn = (value: unknown, name: string): number | null => {
  const found = fieldOf(value, name);
  return typeof found === "number" ? found : null;
};

function parsed(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

class SocketConnection implements Connection {
  #socket: Socket;
  #handlers: Handlers;
  #settings: Settings;
  #requests = 0;
  #waiting = new Map<number, (answer: unknown) => void>();
  #walletOf = new Map<number, string>();
  #subscriptionsOf = new Map<string, number[]>();

  constructor(socket: Socket, handlers: Handlers, settings: Settings) {
    this.#socket = socket;
    this.#handlers = handlers;
    this.#settings = settings;
  }

  request(method: string, params: unknown[]): Promise<unknown> {
    return new Promise((done) => {
      const id = (this.#requests += 1);
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        done(null);
      }, this.#settings.answerMs);
      timer.unref();
      this.#waiting.set(id, (answer) => {
        clearTimeout(timer);
        this.#waiting.delete(id);
        done(answer);
      });
      this.#socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
  }

  async watch(wallet: string): Promise<boolean> {
    const confirmed = await Promise.all(watchedAccounts(wallet, this.#settings.mint).map((account) => this.#subscribe(wallet, account)));
    return confirmed.every(Boolean);
  }

  async #subscribe(wallet: string, account: string): Promise<boolean> {
    for (let attempt = 0; attempt < SUBSCRIBE_TRIES; attempt += 1) {
      const subscription = numberIn(await this.request("accountSubscribe", [account, { encoding: "jsonParsed", commitment: "confirmed" }]), "result");
      if (subscription !== null) {
        this.#walletOf.set(subscription, wallet);
        this.#subscriptionsOf.set(wallet, [...(this.#subscriptionsOf.get(wallet) ?? []), subscription]);
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, this.#settings.retryMs));
    }
    return false;
  }

  unwatch(wallet: string): void {
    for (const subscription of this.#subscriptionsOf.get(wallet) ?? []) {
      this.#walletOf.delete(subscription);
      this.request("accountUnsubscribe", [subscription]);
    }
    this.#subscriptionsOf.delete(wallet);
  }

  async read(wallet: string, minSlot: number | null): Promise<ReadBalance> {
    const { rpc, mint, fetch } = this.#settings;
    return await readBalance({ rpc, wallet, mint, minSlot, fetch });
  }

  close(): void {
    this.#socket.close();
  }

  receive(text: unknown): void {
    const message = parsed(text);
    const id = numberIn(message, "id");
    const answered = id === null ? undefined : this.#waiting.get(id);
    if (answered) return answered(message);
    const method = fieldOf(message, "method");
    const params = fieldOf(message, "params");
    const result = fieldOf(params, "result");
    if (method === "slotNotification" && result) this.#handlers.onSlot(numberIn(result, "slot"));
    if (method === "accountNotification") this.#readChanged(numberIn(params, "subscription"), numberIn(fieldOf(result, "context"), "slot"));
  }

  #readChanged(subscription: number | null, changedAt: number | null): void {
    const wallet = subscription === null ? undefined : this.#walletOf.get(subscription);
    if (!wallet) return;
    this.read(wallet, Number.isInteger(changedAt) ? changedAt : null).then(
      ({ amount, slot, covered }) => this.#handlers.onBalance(wallet, amount, slot ?? changedAt, covered),
      () => this.#handlers.onMiss(wallet),
    );
  }
}

export function websocketProvider({ name, rpc, ws, mint, WebSocketImpl = globalThis.WebSocket, fetch = globalThis.fetch, openMs = 10_000, retryMs = 500, answerMs = 5000 }: SocketProviderOptions): BalanceProvider {
  const open = (handlers: Handlers): Promise<Connection> =>
    new Promise((resolve, reject) => {
      const socket = new WebSocketImpl(ws);
      const connection = new SocketConnection(socket, handlers, { rpc, mint, fetch, retryMs, answerMs });
      let isOpen = false;
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error("no answer"));
      }, openMs);
      socket.onopen = () => {
        isOpen = true;
        clearTimeout(timer);
        connection.request("slotSubscribe", []);
        resolve(connection);
      };
      socket.onmessage = (event) => connection.receive(event.data);
      socket.onclose = () => {
        clearTimeout(timer);
        if (isOpen) handlers.onClose();
        else reject(new Error("closed"));
      };
      socket.onerror = () => {
        if (isOpen) return;
        clearTimeout(timer);
        reject(new Error("couldn't connect"));
      };
    });
  return { name, open };
}
