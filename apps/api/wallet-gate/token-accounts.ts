import { PublicKey } from "@solana/web3.js";

const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"].map((address) => new PublicKey(address));
const ASSOCIATED_ACCOUNTS = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export const NEURON_MINT = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";
export const AMOUNT = /^\d{1,30}$/;

export function watchedAccounts(wallet: string, mint: string): string[] {
  const [owner, token] = [new PublicKey(wallet), new PublicKey(mint)];
  return TOKEN_PROGRAMS.map((program) => PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), token.toBuffer()], ASSOCIATED_ACCOUNTS)[0].toBase58());
}

export function coveredBy(wallet: string, mint: string, accounts: string[]): boolean {
  const watched = new Set(watchedAccounts(wallet, mint));
  return accounts.every((account) => watched.has(account));
}
