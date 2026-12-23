import type { Scenario } from "../scenario.ts";
import { check, checkAndSee, ok, ONE, press, scanned, scene, seen } from "./checkupReader.ts";
import {
  CLOSERS,
  DELEGATES,
  EVERYTHING,
  FAKES,
  fake,
  handover,
  HOSTILE,
  loss,
  OWNER,
} from "./checkupReports.ts";

const FAST_SLOW_LINE =
  "const wait = setTimeout; window.setTimeout = (run, ms) => wait(run, ms === 10000 ? 0 : ms);";
const TOUCH =
  "const match = matchMedia.bind(window); window.matchMedia = (query) => query === '(pointer: coarse)' ? { matches: true } : match(query);";

const HIDE_PORT =
  "document.querySelectorAll('.cu__pick a').forEach((a) => { a.href = a.href.replaceAll(location.port, '0'); });";

const found = (name: string, changes: object, words: string): Scenario =>
  scene(name, { scan: scanned(changes) }, (page) => checkAndSee(page, words));

const failed = (name: string, status: number, body: unknown, words: string): Scenario =>
  scene(name, { scan: { status, body } }, (page) => checkAndSee(page, words));

export const scenarios: readonly Scenario[] = [
  scene("empty form", {}, async () => undefined),
  scene("nothing typed", {}, async (page) => {
    await press(page, "Check");
    await seen(page, "Paste a Solana address first.");
  }),
  scene("bad address", {}, async (page) => {
    await check(page, "0OIl");
    await seen(page, "That isn't a Solana address.");
  }),
  scene("checking", { scan: "never" }, async (page) => {
    await check(page);
    await seen(page, "Reading the last 500 transactions");
  }),
  scene("still checking", { scan: "never", init: FAST_SLOW_LINE }, async (page) => {
    await check(page);
    await seen(page, "Still reading");
  }),
  failed("server busy", 429, { error: "Too many checks from here." }, "Too many checks"),
  failed("server down", 502, { error: "Solana didn't answer in time." }, "didn't answer in time"),
  failed("server says nothing", 500, {}, "The check-up didn't answer."),
  found("nothing found", { strangers: 1 }, "Nothing wrong found"),
  found("no history", { kind: "empty", history: { read: 0 } }, "no transactions yet"),
  found("a fake", { fakes: [fake(1)], fakeCount: 1 }, "Never copy this address"),
  found("many fakes", { fakes: FAKES, fakeCount: 9, strangers: 3 }, "Show 3 more fakes"),
  found("a loss", { losses: [loss(1)] }, "to a fake address"),
  found("open permissions", { delegates: DELEGATES }, "Someone else can move your tokens"),
  found("closers only", { closers: CLOSERS }, "can close your token accounts"),
  found("handed over", { handovers: [handover(1)] }, "Token accounts you handed over"),
  found("handed wallet", { kind: "handed", owner: OWNER }, "handed to a program"),
  found("everything", EVERYTHING, "Token accounts you handed over"),
  found(
    "hostile token name",
    { delegates: DELEGATES, tokens: { [DELEGATES[0]?.mint ?? ""]: { symbol: HOSTILE } } },
    "Someone else can move your tokens",
  ),
  found("a mint", { kind: "mint" }, "a token's mint"),
  found("a program", { kind: "program" }, "It's a program."),
  found("another account", { kind: "other" }, "an account a program keeps"),
  found("a token account", { kind: "token-account", wallet: OWNER }, "That's a token account"),
  scene("all fakes shown", { scan: scanned({ fakes: FAKES, fakeCount: 9 }) }, async (page) => {
    await check(page);
    await press(page, "Show 3 more fakes");
  }),
  scene("mine with no wallet", {}, async (page) => {
    await press(page, "Check the wallet you have connected");
    await seen(page, "This browser has no Solana wallet.");
  }),
  scene("mine with no wallet on a phone", { init: TOUCH }, async (page) => {
    await press(page, "Check the wallet you have connected");
    await seen(page, "Open this page in Phantom");
    await page.evaluate(HIDE_PORT);
  }),
  scene(
    "choosing a wallet",
    { wallet: { ...ONE, names: ["Testwallet", "Other"] } },
    async (page) => {
      await press(page, "Check the wallet you have connected");
      await seen(page, "Pick the wallet to use.");
    },
  ),
  scene("wallet refused", { wallet: { ...ONE, connects: false } }, async (page) => {
    await press(page, "Check the wallet you have connected");
    await seen(page, "The wallet didn't connect.");
  }),
  scene("wallet connected", { wallet: ONE, scan: ok(EVERYTHING) }, async (page) => {
    await press(page, "Check the wallet you have connected");
    await seen(page, "Check So11…1112, the wallet you have connected");
    await seen(page, "Token accounts you handed over");
  }),
];
