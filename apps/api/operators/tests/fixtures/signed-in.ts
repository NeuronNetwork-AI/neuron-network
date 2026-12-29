import { ed25519 } from "@noble/curves/ed25519";
import type { Keypair } from "@solana/web3.js";
import type { OpenLending } from "../../lending/routes.ts";

export const signatureOf = (wallet: Keypair, text: string): string => Buffer.from(ed25519.sign(Buffer.from(text), wallet.secretKey.slice(0, 32))).toString("base64");

export function passOf({ signIns }: OpenLending, wallet: Keypair): string {
  const { sign: message } = signIns.prepare(wallet.publicKey.toBase58());
  return signIns.signIn({ message, signature: signatureOf(wallet, message) }, "1.1.1.1").pass;
}
