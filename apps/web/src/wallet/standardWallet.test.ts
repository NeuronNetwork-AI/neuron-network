import { expect, test } from "vite-plus/test";
import { fakeWallet } from "../testing/fakeWallet.ts";
import { standardChoice } from "./standardWallet.ts";

const MESSAGE = new Uint8Array([2]);

test("a wallet that signs gives back its signature", async () => {
  const wallet = await standardChoice(fakeWallet()).connect("ask");

  expect([...(await wallet.sign(MESSAGE))]).toEqual([9, 8, 7]);
});

test("a wallet that signs another message than the page showed is refused", async () => {
  const swapping = fakeWallet({ signs: () => new Uint8Array([1]) });
  const wallet = await standardChoice(swapping).connect("ask");

  await expect(wallet.sign(MESSAGE)).rejects.toThrow("the wallet changed the message");
});

test("a wallet that can't send from a page says so", async () => {
  const wallet = await standardChoice(fakeWallet()).connect("ask");

  expect(wallet.send).toBeNull();
});
