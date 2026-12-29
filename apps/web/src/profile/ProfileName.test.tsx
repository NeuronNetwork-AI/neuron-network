import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vite-plus/test";
import { fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import { openOwn, record } from "./openProfile.tsx";

const MESSAGE = `Neuron Network: my profile

Name: Robin
Character: Mia, a shy cat who loves the moon
Send it into the story: no

Wallet: 7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz
Chain: 4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY
Time: 2026-12-23T12:00:00.000Z

Signing this costs nothing and moves no funds. Your profile and wallet address are public.`;

const asks = answer(200, { sign: MESSAGE });
const saved = answer(200, { ok: true, profile: record({ name: "Robin" }) });
const box = () => screen.getByRole("textbox", { name: "Display name" });

function recordingWallet() {
  const signed: number[][] = [];
  const wallet = fakeWallet({
    signs: (message) => {
      signed.push([...message]);
      return message;
    },
  });
  return { signed, wallets: [wallet] };
}

async function save(name: string): Promise<void> {
  await userEvent.clear(box());
  if (name) await userEvent.type(box(), name);
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));
}

test("the wallet signs the server's message byte for byte", async () => {
  const { signed, wallets } = recordingWallet();
  await openOwn({ wallets, posts: [answer(200, { sign: "é\n " })] });

  await save("Robin");

  expect(signed).toEqual([[195, 169, 10, 32]]);
});

test("a name is sent with the character unchanged, then the signed message", async () => {
  const { posted } = await openOwn({ posts: [asks, saved] });

  await save("Robin");

  await screen.findByText("Saved. Your profile's name is Robin.");
  expect(posted).toEqual([
    {
      wallet: WALLET_ADDRESS,
      name: "Robin",
      character: { name: "Mia", trait: "shy", type: "cat", love: "the moon" },
      visit: false,
    },
    { message: MESSAGE, signature: "CQgH" },
  ]);
  expect(screen.getByRole("heading", { name: "Robin" })).toBeTruthy();
});

test("a name is tidied of spare spaces before it is sent", async () => {
  const { posted } = await openOwn({ posts: [answer(200, { message: "No." })] });

  await save("  Robin   Two ");

  expect(posted).toMatchObject([{ name: "Robin Two" }]);
  expect(box()).toHaveProperty("value", "Robin Two");
});

test.for([
  ["  Sam ", "Sam is your name already."],
  ["Sam", "Sam is your name already."],
])("the name %j is not sent again", async ([typed, note]) => {
  const { posted } = await openOwn();

  await save(typed ?? "");

  expect(screen.getByText(note ?? "")).toBeTruthy();
  expect(posted).toEqual([]);
});

test("removing the name leaves the profile showing the wallet address", async () => {
  const cleared = answer(200, { ok: true, profile: record({ name: null }) });
  await openOwn({ posts: [asks, cleared] });

  await save("");

  const note = "Saved. Your profile shows your wallet address again.";
  expect(await screen.findByText(note)).toBeTruthy();
});

test.for([
  ["a name the server turns down says why", [answer(400, { message: "Taken." })], "Taken."],
  [
    "a refusal with no reason says to try later",
    [answer(503, {})],
    "Profiles can't be changed right now. Try again in a minute.",
  ],
  [
    "a signed name the server turns down says why",
    [asks, answer(400, { message: "Too slow." })],
    "Too slow.",
  ],
  [
    "a server that can't be reached says it didn't go through",
    [() => Promise.reject(new TypeError("down"))],
    "That didn't go through. Check your connection and try again.",
  ],
  [
    "markup in why a name was refused is shown as text",
    [answer(400, { message: "<b>no</b>" })],
    "<b>no</b>",
  ],
] as const)("%s", async ([, posts, note]) => {
  await openOwn({ posts });

  await save("Robin");

  expect(await screen.findByText(note)).toBeTruthy();
  expect(box()).toHaveProperty("value", "Robin");
  expect(screen.getByRole("button", { name: "Save name" })).toHaveProperty("disabled", false);
});

test("a name the wallet doesn't sign is not saved", async () => {
  const wallets = [fakeWallet({ signs: () => new Uint8Array([0]) })];
  const { posted } = await openOwn({ wallets, posts: [asks] });

  await save("Robin");

  const note = "Nothing was saved, because the wallet didn't sign it.";
  expect(await screen.findByText(note)).toBeTruthy();
  expect(posted).toHaveLength(1);
});

test("the button can't be pressed again while a name is being saved", async () => {
  const { posted } = await openOwn({ posts: [() => new Promise<Response>(() => undefined)] });

  await save("Robin");
  await userEvent.type(box(), "{Enter}");

  expect(screen.getByRole("button", { name: "Save name" })).toHaveProperty("disabled", true);
  expect(posted).toHaveLength(1);
});

test("typing again puts the advice back", async () => {
  await openOwn();
  await save("Sam");

  await userEvent.type(box(), "m");

  const advice = "2 to 20 letters or numbers. Your wallet signs the change, which is free.";
  expect(screen.getByText(advice)).toBeTruthy();
});
