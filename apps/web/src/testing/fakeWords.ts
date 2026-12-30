import type { SignInFields } from "../wallet/wordsToSign.ts";
import { WALLET_ADDRESS } from "./fakeWallet.ts";

const FIELDS: SignInFields = {
  domain: "neuronnetwork.dev",
  address: WALLET_ADDRESS,
  statement: "Link machine Abcd to my wallet.",
  uri: "https://neuronnetwork.dev",
  version: "1",
  nonce: "3f9a1c7e5b2d4860",
  issuedAt: "2026-12-29T14:05:09.120Z",
  expirationTime: "2026-12-29T14:10:09.120Z",
  resources: ["urn:neuron:chain:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"],
};

export function fakeWords(sign: string) {
  return { sign, signIn: FIELDS };
}
