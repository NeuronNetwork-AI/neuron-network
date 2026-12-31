import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import { HolderError, Holders } from "../../wallet-gate/index.ts";
import { settle, terminal } from "./fake-chain.ts";
import { ChatRooms, chatRoutes } from "../index.ts";
import { REFUSALS } from "../refusals.ts";
import { ChatEvent, ChatState, MessagePosted, Sent, SentAnswers } from "../schemas.ts";

const MINUTE_MS = 60_000;

async function pageOf(t: TestContext, chats: ChatRooms) {
  const api = createApi({ features: [chatRoutes({ allowed: () => true, chats, refusedByGate: (error) => error instanceof HolderError })], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/chat`;
  const post = async (message: object) => {
    assert.ok(MessagePosted.safeParse(message).success, JSON.stringify(message));
    const answer = await fetch(at, { method: "POST", body: JSON.stringify(message) });
    await settle();
    return { status: answer.status, body: (await answer.json()) as unknown };
  };
  const send = async (message: object) => Sent.parse((await post(message)).body).chat;
  const stream = async (chat: string) => {
    const heard = { text: "" };
    await new Promise<void>((resolve) => http.get(`${at}/events?chat=${chat}`, (res) => res.setEncoding("utf8").on("data", (some: string) => {
      heard.text += some;
      resolve();
    })));
    return () => [...heard.text.matchAll(/^data: (.*)$/gm)].map(([, event = ""]) => ChatEvent.parse(JSON.parse(event)));
  };
  return { post, send, stream, state: async () => ChatState.parse(await (await fetch(at)).json()) };
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(done(), `never happened: ${done}`);
}

for (const lane of [false, true]) {
  test(`contract and answers agree in every event of a conversation, ${lane ? "on" : "off"} the model lane`, async (t) => {
    const { chats, chain, clock } = terminal({ gated: true }, { slots: 2, running: 1 });
    chain.b.lane = lane;
    const page = await pageOf(t, new ChatRooms([{ id: "m", name: "M", line: "A line.", chats }], { live: () => new Set(["m"]) }));
    const letReply = async () => {
      chain.release();
      await settle();
    };

    const chat = await page.send({ text: "Hi" });
    const first = await page.stream(chat);
    const second = await page.stream(await page.send({ text: "Hi", model: "m" }));
    await letReply();
    await page.send({ text: "More", chat });
    chain.state.fail = 1;
    await letReply();
    await letReply();
    const late = await page.stream(chat);
    clock.t += 200 * MINUTE_MS;
    chats.sweep();
    const gone = await page.stream("nope");

    const typesOf = (events: ChatEvent[]) => events.map(({ type }) => type);
    await until(() => typesOf(late()).includes("closed") && typesOf(second()).includes("closed"));
    assert.deepEqual(typesOf(first().filter(({ type }) => type !== "text" && type !== "work")), ["hello", "end", "you", "waiting", "starting", "start", "end", "closed"]);
    assert.deepEqual(typesOf(second()), ["hello", "starting", "start", "error", "closed"]);
    assert.deepEqual(typesOf(gone()), ["gone"]);
    const heard = new Set(typesOf([...first(), ...second(), ...late(), ...gone()]));
    assert.deepEqual(heard, new Set(ChatEvent.options.map(({ shape }) => shape.type.value)));
  });
}

test("contract and answers agree in what the page is told of the terminal, with a free and a gated model", async (t) => {
  const passes = { check: async () => {}, rule: () => ({ minUsd: 50, minFrom: null }), sweep: () => {} };
  const rooms = ["free", "kept"].map((id) => ({ id, name: id, line: "A line.", holders: id === "kept", chats: terminal().chats }));
  const { state } = await pageOf(t, new ChatRooms(rooms, { live: () => new Set(["free", "kept"]), passes }));

  assert.deepEqual((await state()).models, [{ id: "free", name: "free", line: "A line." }, { id: "kept", name: "kept", line: "A line.", holders: true, minUsd: 50, minFrom: null }]);
});

test("contract and answers agree before any model is open, and for every rule the wallet gate can give", async (t) => {
  const none = await pageOf(t, new ChatRooms([{ id: "m", name: "M", line: "", holders: false, chats: null }], { live: () => new Set() }));
  assert.deepEqual(await none.state(), { open: 0, waiting: 0, writing: 0, replies: 0, textMax: 500, maxNew: 192, models: [] });

  const minFrom = Date.parse("2026-12-24T00:00:00.000Z");
  const price = async () => ({ usd: 1, decimals: 6 });
  for (const [options, rule] of [
    [{}, {}],
    [{ minUsd: 50, price }, { minUsd: 50, minFrom: null }],
    [{ minUsd: 50, price, minFrom }, { minUsd: 50, minFrom: "2026-12-24T00:00:00.000Z" }],
  ] as const) {
    const passes = new Holders({ site: "https://neuronnetwork.dev", chain: "a chain", balance: async () => 0n, ...options });
    const { state } = await pageOf(t, new ChatRooms([{ id: "kept", name: "Kept", line: "", holders: true, chats: terminal().chats }], { live: () => new Set(["kept"]), passes }));
    assert.deepEqual((await state()).models, [{ id: "kept", name: "Kept", line: "", holders: true, ...rule }]);
  }
});

test("contract and answers agree in what a page finds at each moment of a message", async (t) => {
  const { chats, chain } = terminal({ gated: true }, { slots: 2, running: 1 });
  let encode = (_ids: number[]): void => {};
  chain.b.turnIds = () => new Promise((resolve) => {
    encode = resolve;
  });
  const page = await pageOf(t, new ChatRooms([{ id: "m", name: "M", line: "", chats }], { live: () => new Set(["m"]) }));
  const found = async (chat: string) => {
    const [hello] = (await page.stream(chat))();
    assert.ok(hello?.type === "hello");
    return hello.now;
  };
  const first = await page.send({ text: "Hi" });
  const second = await page.send({ text: "Me too" });
  const early = { reply: "", session: null, promptTx: null, sent: 0 };

  assert.deepEqual(await found(first), { turn: 1, text: "Hi", state: "starting", ahead: 0, ...early });
  assert.deepEqual(await found(second), { turn: 1, text: "Me too", state: "waiting", ahead: 0, ...early });
  encode([72]);
  await settle();
  assert.deepEqual(await found(first), { turn: 1, text: "Hi", state: "reading", ahead: 0, reply: "", session: "S0", promptTx: "create", sent: 0 });
  chain.release();
  await settle();
  assert.equal(await found(first), null);
});

test("contract and answers agree in each refusal of the wallet gate", async (t) => {
  const wallet = Keypair.generate();
  const solana = { amount: 5_000_000n, isDown: false };
  const clock = { t: Date.parse("2026-12-22T12:00:00.000Z") };
  const passes = new Holders({
    site: "https://neuronnetwork.dev",
    chain: "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B",
    now: () => clock.t,
    limits: { lookupsPerMin: 1 },
    minUsd: 1,
    minFrom: clock.t + 60 * MINUTE_MS,
    balance: async () => {
      if (solana.isDown) throw new Error("no answer");
      return solana.amount;
    },
    price: async () => {
      throw new Error("no price");
    },
  });
  const message = passes.prepare({ wallet: wallet.publicKey.toBase58() }).sign;
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), wallet.secretKey.slice(0, 32))).toString("base64");
  const { pass } = await passes.signIn({ message, signature });
  const { post } = await pageOf(t, new ChatRooms([{ id: "kept", name: "Kept", line: "A line.", holders: true, chats: terminal().chats }], { live: () => new Set(["kept"]), passes }));
  const refusedWith = async (status: 401 | 403 | 503) => {
    const answer = await post({ text: "Hi", pass });
    assert.equal(answer.status, status, JSON.stringify(answer.body));
    return SentAnswers[status].parse(answer.body).error;
  };

  const { status, body } = await post({ text: "Hi" });
  assert.deepEqual([status, SentAnswers[401].parse(body).error], [401, "pass"]);
  clock.t += 100 * MINUTE_MS;
  solana.isDown = true;
  assert.equal(await refusedWith(503), "lookup");
  assert.equal(await refusedWith(503), "busy");
  clock.t += 2 * MINUTE_MS;
  solana.isDown = false;
  assert.equal(await refusedWith(503), "price");
  clock.t += 20 * MINUTE_MS;
  solana.amount = 0n;
  assert.equal(await refusedWith(403), "none");
});

test("catalogue and contract hold the same refusals, each under its own status", () => {
  const inContract = ([400, 401, 403, 404, 409, 413, 429, 503] as const).flatMap((status) => SentAnswers[status].shape.error.options.map((code) => `${status} ${code}`));
  const inCatalogue = Object.entries(REFUSALS).map(([code, { status }]) => `${status} ${code}`);
  const byTheRoute = ["400 body", "404 closed", "413 size"];
  const byTheGate = ["401 pass", "403 none", "503 lookup", "503 busy", "503 price"];

  assert.deepEqual(new Set(inContract), new Set([...inCatalogue, ...byTheRoute, ...byTheGate]));
});

test("the written contract holds every address of a conversation", () => {
  const { paths } = JSON.parse(fs.readFileSync(new URL("../../contract/openapi.json", import.meta.url), "utf8")) as { paths: Record<string, object> };

  assert.deepEqual([paths["/feed/chat"], paths["/feed/chat/events"]].map((methods) => Object.keys(methods ?? {}).sort()), [["get", "post"], ["get"]]);
});
