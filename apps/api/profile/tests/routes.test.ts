import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { createApi, logOf } from "../../contract/index.ts";
import { profileRoutes } from "../index.ts";
import type { ProfileParts } from "../index.ts";
import { ProfileError } from "../refusals.ts";
import { PageAnswers, PictureAnswers, PostAnswers, ProfileAnswers } from "../schemas.ts";

type Steps = NonNullable<ProfileParts["profiles"]>;

const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const STRANGER = "8fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const PNG = Buffer.from([137, 80, 78, 71, 0, 255]);
const NOT_A_PROFILE = "That isn't a profile this page made. Send it again.";
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };
const CLOSED = { error: "closed", message: "The story isn't taking characters right now." };

const answering = (seen: unknown[] = []) => ({
  prepare: (body, client) => { seen.push(["prepare", body, client]); return { sign: "text" }; },
  submit: (body, client) => { seen.push(["submit", body, client]); return { ok: true }; },
  get: (wallet) => (wallet === WALLET ? { wallet } : null),
  page: (wallet, n) => { seen.push(["page", wallet, n]); return "<p>page</p>"; },
  card: async (wallet, n) => { seen.push(["card", wallet, n]); return n === 40 ? PNG : null; },
}) as Steps;

function answersOf(method: string, at: string): Record<number, unknown> {
  if (method === "POST") return PostAnswers;
  if (at.startsWith("/feed/profiles")) return logOf("Profiles").response;
  if (at.startsWith("/feed/share/")) return PageAnswers;
  return at.startsWith("/feed/card/") ? PictureAnswers : ProfileAnswers;
}

async function served(t: TestContext, deps: Partial<ProfileParts> = {}) {
  const costs: [string, number][] = [];
  const api = createApi({ features: [profileRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0, file: null, site: "https://site.test", profiles: null, ...deps })], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const call = async (method: string, at: string, body: string | null = null) => {
    const r = await fetch(`http://127.0.0.1:${port}${at}`, { method, body, redirect: "manual", headers: { "x-real-ip": "9.9.9.9" } });
    const bytes = Buffer.from(await r.arrayBuffer());
    const read = r.headers.get("content-type") === "application/json" ? JSON.parse(bytes.toString()) : bytes.toString();
    const answer = answersOf(method, at)[r.status];
    if (r.status >= 400 && bytes.length) {
      assert.ok(answer instanceof z.ZodType);
      answer.parse(read);
    }
    return { status: r.status, headers: r.headers, bytes, body: read };
  };
  const said = async (...request: Parameters<typeof call>) => {
    const r = await call(...request);
    return [r.status, r.body];
  };
  const typed = (at: string) => new Promise<number | undefined>((resolve, reject) => {
    http.get({ port, path: at, agent: false }, (r) => {
      r.resume();
      r.on("end", () => resolve(r.statusCode));
    }).on("error", reject);
  });
  return { call, said, typed, post: (body: string) => said("POST", "/feed/profile", body), costs };
}

function logFile(t: TestContext, text: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-profile-routes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "profiles.jsonl");
  fs.writeFileSync(file, text);
  return file;
}

test("a post goes to the step its body asks for, and costs two calls", async (t) => {
  const seen: unknown[] = [];
  const { post, costs } = await served(t, { profiles: answering(seen) });
  assert.deepEqual(await post('{"wallet":"w"}'), [200, { sign: "text" }]);
  assert.deepEqual(await post('{"message":"m","signature":""}'), [200, { ok: true }]);
  assert.deepEqual(seen, [["prepare", { wallet: "w" }, "9.9.9.9"], ["submit", { message: "m", signature: "" }, "9.9.9.9"]]);
  assert.deepEqual(costs, [["9.9.9.9", 2], ["9.9.9.9", 2]]);
});

test("a caller past the allowance is turned down before any step runs", async (t) => {
  const seen: unknown[] = [];
  const { post } = await served(t, { allowed: () => false, profiles: answering(seen) });
  assert.deepEqual(await post("{}"), [429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." }]);
  assert.deepEqual(seen, []);
});

test("a post holds one JSON object of at most 4,096 bytes", async (t) => {
  const { post } = await served(t, { profiles: answering() });
  const sized = (bytes: number) => JSON.stringify({ wallet: "x".repeat(bytes - '{"wallet":""}'.length) });
  assert.equal((await post(sized(4096)))[0], 200);
  assert.deepEqual(await post(sized(4097)), [413, { error: "size", message: NOT_A_PROFILE }]);
  assert.deepEqual(await post("nope"), [400, { error: "body", message: NOT_A_PROFILE }]);
  assert.deepEqual(await post("[]"), [400, { error: "body", message: NOT_A_PROFILE }]);
});

test("a reader is told why their profile was turned down, and when to come back", async (t) => {
  const prepare = () => { throw new ProfileError("wait", "In a minute.", 60); };
  const { post } = await served(t, { profiles: { ...answering(), prepare } });
  assert.deepEqual(await post("{}"), [429, { error: "wait", message: "In a minute.", retryIn: 60 }]);
});

test("an error nobody expected says something went wrong, and keeps the server up", async (t) => {
  const boom = () => { throw new Error("boom"); };
  const { post, said } = await served(t, { profiles: { ...answering(), prepare: boom, get: boom, page: boom, card: async () => boom() } });
  assert.deepEqual(await post("{}"), [500, FAILED]);
  for (const at of [`/feed/profile?wallet=${WALLET}`, `/feed/share/${WALLET}`, `/feed/share/${WALLET}/40`, `/feed/card/${WALLET}/40.png`]) assert.deepEqual(await said("GET", at), [500, FAILED], at);
  assert.deepEqual(await post('{"signature":"s"}'), [200, { ok: true }]);
});

test("anyone can read a wallet's profile for one call, and a wallet with none is an ordinary answer", async (t) => {
  const { said, costs } = await served(t, { profiles: answering() });
  assert.deepEqual(await said("GET", `/feed/profile?wallet=${WALLET}`), [200, { wallet: WALLET }]);
  assert.deepEqual(await said("GET", `/feed/profile?wallet=${STRANGER}`), [200, { none: true, message: "That wallet has no profile here yet." }]);
  assert.deepEqual(costs, [["9.9.9.9", 1], ["9.9.9.9", 1]]);
});

test("asking for a profile without a wallet's address costs nothing", async (t) => {
  const { said, costs } = await served(t, { profiles: answering() });
  for (const at of ["/feed/profile", "/feed/profile?wallet=0OIl", `/feed/profile?wallet=${"1".repeat(31)}`, `/feed/profile?wallet=${"1".repeat(45)}`]) {
    assert.deepEqual(await said("GET", at), [400, { error: "wallet", message: "That isn't a Solana wallet address." }], at);
  }
  assert.deepEqual(costs, []);
});

test("a shared link opens the page of that visit, or of the latest, for one call", async (t) => {
  const seen: unknown[] = [];
  const { call, costs } = await served(t, { profiles: answering(seen) });
  const page = await call("GET", `/feed/share/${WALLET}/40`);
  assert.deepEqual([page.status, page.body, page.headers.get("content-type"), page.headers.get("cache-control")], [200, "<p>page</p>", "text/html; charset=utf-8", "public, max-age=300"]);
  await call("GET", `/feed/share/${WALLET}`);
  assert.deepEqual(seen, [["page", WALLET, 40], ["page", WALLET, null]]);
  assert.deepEqual(costs, [["9.9.9.9", 1], ["9.9.9.9", 1]]);
});

test("a visit's picture is a PNG that is kept for a day, for two calls", async (t) => {
  const seen: unknown[] = [];
  const { call, costs } = await served(t, { profiles: answering(seen) });
  const card = await call("GET", `/feed/card/${WALLET}/40.png`);
  assert.deepEqual([card.status, card.headers.get("content-type"), card.headers.get("content-length"), card.headers.get("cache-control")], [200, "image/png", "6", "public, max-age=86400"]);
  assert.deepEqual(card.bytes, PNG);
  assert.deepEqual(seen, [["card", WALLET, 40]]);
  assert.deepEqual(costs, [["9.9.9.9", 2]]);
});

test("a picture that can't be drawn is a 404 nobody keeps, so it can be asked for again", async (t) => {
  const { call } = await served(t, { profiles: answering() });
  const none = await call("GET", `/feed/card/${WALLET}/41.png`);
  assert.deepEqual([none.status, none.body, none.headers.get("cache-control")], [404, "", "no-store"]);
});

test("an address that names no visit is an empty 404, for free", async (t) => {
  const seen: unknown[] = [];
  const { said, costs } = await served(t, { profiles: answering(seen) });
  const wrong = ["/feed/share/", "/feed/share/short", `/feed/share/${WALLET}/`, `/feed/share/${WALLET}/x`, `/feed/share/${WALLET}/${"1".repeat(13)}`, "/feed/card/", `/feed/card/${WALLET}.png`, `/feed/card/${WALLET}/40`, `/feed/card/${WALLET}/40.png/`, `/feed/card/${WALLET}/${"1".repeat(13)}.png`];
  for (const at of wrong) assert.deepEqual(await said("GET", at), [404, ""], at);
  assert.deepEqual([seen, costs], [[], []]);
});

test("an address spelled with codes, or one that tries to leave its folder, names no visit", async (t) => {
  const seen: unknown[] = [];
  const { typed, costs } = await served(t, { profiles: answering(seen) });
  const coded = `%37${WALLET.slice(1)}`;
  const wrong = [
    `/feed/share/${coded}`, `/feed/share/${coded}/40`, `/feed/share/${WALLET}/%340`, `/feed/share/${WALLET}%2F40`, `/feed/card/${coded}/40.png`, `/feed/card/${WALLET}/%340.png`, `/feed/card/${WALLET}/40%2Epng`, `/feed/card/${WALLET}/40.PNG`,
    `/feed/share/../profiles`, `/feed/share/%2e%2e/profiles`, `/feed/share/..%2f..%2fetc%2fpasswd`, `/feed/card/${WALLET}/../../profiles`, `/feed/card/${WALLET}/..%2f40.png`, `/feed/card/${WALLET}/40.png%00`,
    `/feed/share/${WALLET}/-1`, `/feed/share/${WALLET}/4.0`, `/feed/share/${WALLET}/1e3`, `/feed/share/${WALLET}/ 40`.replace(" ", "+"), `/feed/share/${WALLET}/40/`, `/feed/share/${WALLET}//40`, `/feed/share//${WALLET}`, `/feed/share/${WALLET};x`, `/feed/share/${WALLET}/40#x`, `/feed/share/${WALLET}/%`, `/feed/share/${"1".repeat(2000)}`,
  ];
  for (const at of wrong) assert.equal(await typed(at), 404, at);
  assert.deepEqual([seen, costs], [[], []]);
});

test("a shared visit's address may carry a query, as links do once they are passed on", async (t) => {
  const seen: unknown[] = [];
  const { said, typed } = await served(t, { profiles: answering(seen) });
  for (const at of [`/feed/share/${WALLET}/40?utm_source=x`, `/feed/share/${WALLET}?n=2`, `/feed/card/${WALLET}/40.png?v=2&v=3`]) assert.equal(await typed(at), 200, at);
  assert.deepEqual(seen, [["page", WALLET, 40], ["page", WALLET, null], ["card", WALLET, 40]]);
  for (const query of [`wallet=${WALLET}&wallet=${STRANGER}`, `x=1&wallet=${WALLET}`, `wallet=${WALLET}?x=1`, `wallet=%37${WALLET.slice(1)}`]) assert.deepEqual(await said("GET", `/feed/profile?${query}`), [200, { wallet: WALLET }], query);
});

test("a visit's number is read as a number, up to twelve digits", async (t) => {
  const seen: unknown[] = [];
  const { typed } = await served(t, { profiles: answering(seen) });
  await typed(`/feed/share/${WALLET}/0040`);
  await typed(`/feed/share/${WALLET}/999999999999`);
  assert.deepEqual(seen, [["page", WALLET, 40], ["page", WALLET, 999999999999]]);
});

test("a caller past the allowance gets no profile, page, picture or log", async (t) => {
  const seen: unknown[] = [];
  const { said } = await served(t, { allowed: () => false, profiles: answering(seen), file: logFile(t, "{}\n") });
  for (const at of [`/feed/profile?wallet=${WALLET}`, `/feed/share/${WALLET}/40`, `/feed/card/${WALLET}/40.png`, "/feed/profiles"]) assert.deepEqual(await said("GET", at), [429, TOO_MANY], at);
  assert.deepEqual(seen, []);
});

test("while characters are off, profiles are closed and a shared link goes to the story, for free", async (t) => {
  const { call, said, post, costs } = await served(t);
  assert.deepEqual(await post("{}"), [404, CLOSED]);
  assert.deepEqual(await said("GET", "/feed/profile?wallet=nope"), [404, CLOSED]);
  assert.deepEqual(await said("GET", `/feed/card/${WALLET}/40.png`), [404, ""]);
  const shared = await call("GET", `/feed/share/${WALLET}/40`);
  assert.deepEqual([shared.status, shared.headers.get("location"), shared.headers.get("cache-control")], [302, "https://site.test/story/", "no-store"]);
  for (const at of ["/feed/share/short", `/feed/share/${WALLET}/x`, "/feed/card/short/40.png"]) assert.deepEqual(await said("GET", at), [404, ""], at);
  assert.deepEqual(costs, []);
});

test("anyone can read the log from any byte for ten calls, even while characters are off", async (t) => {
  const { call, costs } = await served(t, { file: logFile(t, '{"a":1}\n{"b":2}\n') });
  const whole = await call("GET", "/feed/profiles");
  assert.deepEqual([whole.status, whole.body, whole.headers.get("x-profiles-next"), whole.headers.get("x-profiles-size")], [200, '{"a":1}\n{"b":2}\n', "16", "16"]);
  assert.equal((await call("GET", "/feed/profiles?from=8")).body, '{"b":2}\n');
  assert.deepEqual(costs, [["9.9.9.9", 10], ["9.9.9.9", 10]]);
});

test("a server where nobody has made a profile says so", async (t) => {
  const { said, costs } = await served(t);
  assert.deepEqual(await said("GET", "/feed/profiles"), [404, { error: "none", message: "No profiles have been made here." }]);
  assert.deepEqual(costs, []);
});

test("every other method and address is an empty 404", async (t) => {
  const { said } = await served(t, { profiles: answering() });
  const others = [["GET", "/feed/profile/"], ["GET", "/feed/profiles/"], ["GET", "/feed/share"], ["GET", "/feed/card"], ["GET", "/feed/shared/x"], ["POST", "/feed/profiles"], ["PUT", "/feed/profile"], ["OPTIONS", "/feed/profile"], ["POST", `/feed/share/${WALLET}`], ["POST", `/feed/card/${WALLET}/40.png`]] as const;
  for (const [method, at] of others) assert.deepEqual(await said(method, at), [404, ""], `${method} ${at}`);
});
