import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Guests } from "../guests.ts";
import { buildMessage } from "../message.ts";
import { Profiles } from "../profiles.ts";
import type { SheetInput, SignedInput } from "../profiles.ts";
import { ProfileError } from "../refusals.ts";
import { found } from "../../../../tests/shared/found.ts";

type Reader = { wallet: string; sign: (text: string) => string };
type Limits = NonNullable<ConstructorParameters<typeof Profiles>[0]["limits"]>;

const START = "2026-12-12T12:00:00.000Z";
const MINUTE = 60_000;
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const MIA = { name: "Mia", trait: "shy", type: "cat", love: "the moon" };
const LINES = [{ n: 40, who: null, line: "Mia came to play." }, { n: 41, who: "Mia", line: "Hello!" }, { n: 42, who: "Lily", line: "Welcome!" }];
const refused = (code: string, more: Partial<Pick<ProfileError, "status" | "message" | "retryIn">> = {}) => (error: unknown) => {
  assert.ok(error instanceof ProfileError);
  assert.deepEqual({ code: error.code, ...Object.fromEntries(Object.keys(more).map((key) => [key, Reflect.get(error, key)])) }, { code, ...more });
  return true;
};
const reader = (): Reader => {
  const key = Keypair.generate();
  return { wallet: key.publicKey.toBase58(), sign: (text) => Buffer.from(ed25519.sign(Buffer.from(text), key.secretKey.slice(0, 32))).toString("base64") };
};

function opened(limits: Limits = {}) {
  const clock = { t: Date.parse(START) };
  const now = () => clock.t;
  const guests = new Guests({ castNames: ["Lily", "Ben"], loves: ["the moon", "stars"], now, onWelcomed: () => {}, onSaid: () => {}, onLeft: () => {} });
  const profiles = new Profiles({ guests, chain: CHAIN, limits, now });
  const save = (who: Reader, wanted: SheetInput = {}, client = "one place") => {
    const message = profiles.prepare({ wallet: who.wallet, character: MIA, ...wanted }, client);
    const signed = profiles.check({ message, signature: who.sign(message) }, client);
    profiles.apply(signed);
    return signed;
  };
  return { profiles, clock, save };
}

test("a signed profile holds all that proves the wallet chose it", () => {
  const { profiles, save } = opened();
  const who = reader();
  assert.equal(profiles.get(who.wallet), null);
  const signed = save(who, { name: "Zed", character: { ...MIA, name: "mia" }, visit: true });
  const message = buildMessage({ name: "Zed", character: MIA, visit: true, wallet: who.wallet, chain: CHAIN, time: START });
  const { id, ...rest } = signed;
  assert.deepEqual(rest, { type: "profile", wallet: who.wallet, name: "Zed", character: MIA, visit: true, chain: CHAIN, message, signature: who.sign(message) });
  assert.match(id, /^[\w-]{12}$/);
  const { name, since, character, visits, said, lines } = found(profiles.get(who.wallet));
  assert.deepEqual({ name, since, character, visits, said, lines }, { name: "Zed", since: START, character: { ...MIA, about: "a shy cat who loves the moon" }, visits: 0, said: 0, lines: [] });
  assert.equal(profiles.options.count, 1);
});

test("a profile that would be turned down is never given to the wallet to sign", () => {
  const { profiles } = opened();
  const { wallet } = reader();
  const wrong: [SheetInput, string][] = [
    [{ wallet: "nope", character: MIA }, "wallet"],
    [{ wallet: 7, character: MIA }, "wallet"],
    [{ wallet }, "name"],
    [{ wallet, character: "Mia" }, "name"],
    [{ wallet, character: { ...MIA, name: "Lily" } }, "taken"],
    [{ wallet, character: { ...MIA, love: "money" } }, "sheet"],
    [{ wallet, character: MIA, name: "Neuron Team" }, "blocked"],
    [{ wallet, character: MIA, name: "Z" }, "display"],
  ];
  for (const [sheet, code] of wrong) assert.throws(() => profiles.prepare(sheet, "one place"), refused(code), JSON.stringify(sheet));
});

test("a display name belongs to the wallet that took it, whatever the capitals, until it lets it go", () => {
  const { profiles, clock, save } = opened();
  const [first, other] = [reader(), reader()];
  save(first, { name: "Zed" });
  assert.throws(() => save(other, { name: "ZED" }), refused("taken", { message: "ZED is another reader's name. Pick another one." }));
  clock.t += MINUTE;
  save(first, { name: "" });
  save(other, { name: "zed" });
  assert.deepEqual([found(profiles.get(first.wallet)).name, profiles.get(other.wallet)?.name], [null, "zed"]);
});

test("saving the same profile again changes nothing, and is turned down", () => {
  const { clock, save } = opened();
  const who = reader();
  save(who, { name: "Zed" });
  clock.t += MINUTE;
  assert.throws(() => save(who, { name: "Zed" }), refused("same"));
  assert.equal(save(who, { name: "zed" }).name, "zed");
});

test("a profile needs its own wallet's signature, fresh, once, for this chain", () => {
  const { profiles, clock } = opened();
  const who = reader();
  const message = profiles.prepare({ wallet: who.wallet, character: MIA, visit: true }, "one place");
  const signature = who.sign(message);
  const send = (signed: SignedInput) => profiles.check(signed, "one place");
  for (const bad of [reader().sign(message), "", "AAAA", undefined, 7]) assert.throws(() => send({ message, signature: bad }), refused("signature"), String(bad));
  assert.throws(() => send({ message: message.replace("shy", "bold"), signature }), refused("signature"));
  for (const bad of [`${message} `, undefined, 7]) assert.throws(() => send({ message: bad, signature }), refused("message"));
  assert.throws(() => send({ message: message.replace(CHAIN, who.wallet), signature }), refused("chain"));
  assert.throws(() => send({ message: message.replace("2026-12-12", "2026-99-12"), signature }), refused("stale"));
  clock.t += 5 * MINUTE + 1;
  assert.throws(() => send({ message, signature }), refused("stale"));
  clock.t -= 1;
  profiles.apply(send({ message, signature }));
  assert.throws(() => send({ message, signature }), refused("again"));
});

test("one place can't make profiles without end, and only signed ones count", () => {
  const { profiles, clock, save } = opened({ clientPerWindow: 2, clientPerDay: 3 });
  for (let i = 0; i < 5; i++) profiles.prepare({ wallet: reader().wallet, character: MIA }, "one place");
  save(reader());
  save(reader());
  assert.throws(() => save(reader()), refused("rate", { status: 429, retryIn: 600 }));
  save(reader(), {}, "another place");
  clock.t += 10 * MINUTE;
  save(reader());
  clock.t += 10 * MINUTE;
  assert.throws(() => save(reader()), refused("rate", { status: 429, retryIn: undefined }));
  clock.t += 24 * 60 * MINUTE;
  save(reader());
});

test("a visit goes on its wallet's profile, and any turn of it finds it whole", () => {
  const { profiles, save } = opened({ visitsKept: 2, linesKept: 4 });
  const who = reader();
  const at = (n: number) => LINES.map((line, i) => ({ ...line, n: n + i }));
  const visit = (n: number, name = "Mia") => profiles.noteVisit({ wallet: who.wallet, name, about: `about ${name}`, lines: at(n), ended: START });
  assert.equal(profiles.latestVisit(who.wallet), null);
  visit(10);
  assert.equal(profiles.get(who.wallet), null);
  save(who);
  visit(40);
  visit(90, "Tom");
  for (const n of [40, 41, 42]) assert.deepEqual(profiles.visitAt(who.wallet, n), { n: 40, name: "Mia", about: "about Mia", lines: at(40) });
  assert.equal(profiles.latestVisit(who.wallet)?.n, 90);
  assert.deepEqual([profiles.visitAt(who.wallet, 43), profiles.visitAt("nobody", 40)], [null, null]);
  visit(140);
  assert.deepEqual([profiles.visitAt(who.wallet, 40), profiles.visitAt(who.wallet, 91)?.n], [null, 90]);
  const shown = found(profiles.get(who.wallet));
  assert.deepEqual([shown.visits, shown.said, shown.lines.map(({ n }) => n), shown.lines[0]?.at], [3, 2, [92, 140, 141, 142], START]);
});

test("a visit that doesn't say what its character was is shown with the character its wallet has now, if that is still the one", () => {
  const { profiles, save } = opened();
  const who = reader();
  save(who);
  profiles.noteVisit({ wallet: who.wallet, name: "Mia", lines: LINES });
  profiles.noteVisit({ wallet: who.wallet, name: "Tom", lines: [{ n: 50, who: "Tom", line: "Hi!" }] });
  assert.deepEqual([profiles.visitAt(who.wallet, 40)?.about, found(profiles.visitAt(who.wallet, 50)).about], ["a shy cat who loves the moon", null]);
  assert.equal(profiles.get(who.wallet)?.lines[0]?.at, null);
});

test("what a wallet did counts for it before it has a profile, so nothing is lost", () => {
  const { profiles, save } = opened();
  const who = reader();
  profiles.activity.noteAsk({ type: "asked", id: "q1", wallet: who.wallet, to: "lily", text: "Why?" });
  const { questions, name, character, since } = found(profiles.get(who.wallet));
  assert.deepEqual([questions.asked, name, character, since], [1, null, null, null]);
  save(who, { name: "Zed" });
  assert.deepEqual([profiles.get(who.wallet)?.name, profiles.get(who.wallet)?.questions.asked], ["Zed", 1]);
});
