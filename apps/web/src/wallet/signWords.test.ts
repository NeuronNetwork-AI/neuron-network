import { expect, test, vi } from "vite-plus/test";
import { fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { fakeWords } from "../testing/fakeWords.ts";
import { phantomChoice } from "./phantomWallet.ts";
import { standardChoice } from "./standardWallet.ts";

const { sign: text, signIn: fields } = fakeWords("the words é");
const WORDS = { text, signIn: fields };
const BY_MESSAGE = [9, 8, 7];
const BY_SIGN_IN = [1, 2, 3];
const bytesOf = (words: string) => new TextEncoder().encode(words);

function signInWallet(signs: { readonly text?: string; readonly address?: string } = {}) {
  const { text: signed = text, address = WALLET_ADDRESS } = signs;
  const signIn = vi.fn(async () => [
    {
      account: { address },
      signedMessage: bytesOf(signed),
      signature: new Uint8Array(BY_SIGN_IN),
    },
  ]);
  const messages: string[] = [];
  const signsMessage = (message: Uint8Array) => {
    messages.push(new TextDecoder().decode(message));
    return message;
  };
  return { wallet: fakeWallet({ signIn, signs: signsMessage }), signIn, messages };
}

test("a wallet with a sign-in of its own is asked with the site as a field, so it can check it", async () => {
  const { wallet, signIn, messages } = signInWallet();
  const connected = await standardChoice(wallet).connect("ask");

  const signature = await connected.signWords(WORDS);

  expect([...signature]).toEqual(BY_SIGN_IN);
  expect(signIn).toHaveBeenCalledExactlyOnceWith(fields);
  expect(messages).toEqual([]);
});

test.for([
  ["writes the words its own way", { text: "other words" }],
  ["signs with another account", { address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM" }],
] as const)("a wallet that %s is asked to sign the server's text instead", async ([, signs]) => {
  const { wallet, messages } = signInWallet(signs);
  const connected = await standardChoice(wallet).connect("ask");

  const signature = await connected.signWords(WORDS);

  expect([...signature]).toEqual(BY_MESSAGE);
  expect(messages).toEqual(["the words é"]);
});

test("a wallet that refuses the sign-in isn't asked again another way", async () => {
  const { wallet, signIn, messages } = signInWallet();
  signIn.mockRejectedValue(new Error("the domain doesn't match"));
  const connected = await standardChoice(wallet).connect("ask");

  await expect(connected.signWords(WORDS)).rejects.toThrow("the domain doesn't match");
  expect(messages).toEqual([]);
});

test("a wallet without a sign-in of its own signs the server's text", async () => {
  const connected = await standardChoice(fakeWallet()).connect("ask");

  expect([...(await connected.signWords(WORDS))]).toEqual(BY_MESSAGE);
});

test("Phantom's older way signs the server's text", async () => {
  const signMessage = vi.fn(async () => ({ signature: new Uint8Array(BY_MESSAGE) }));
  const connect = async () => ({ publicKey: { toString: () => WALLET_ADDRESS } });
  const connected = await phantomChoice({ connect, signMessage }).connect("ask");

  expect([...(await connected.signWords(WORDS))]).toEqual(BY_MESSAGE);
  expect(signMessage).toHaveBeenCalledExactlyOnceWith(bytesOf("the words é"), "utf8");
});
