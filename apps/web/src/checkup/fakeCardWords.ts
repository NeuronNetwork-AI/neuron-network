import type { WalletReport } from "./report.ts";
import { plural } from "./words.ts";

export function fakeCardWords({ fakeCount }: WalletReport) {
  const isOne = fakeCount === 1;
  const who = isOne ? "This address" : "Each of these";
  return {
    title: isOne ? "Never copy this address" : "Never copy these addresses",
    why: `${who} sent your wallet a tiny amount so it would show up in your history, and starts or ends like an address you really use. Wallets show only the marked characters, so in a list the two look the same. Copy addresses from a saved contact, never from your history.`,
  };
}

export function unlistedWords({ fakeCount, fakes }: WalletReport): string | null {
  if (fakeCount <= fakes.length) return null;
  const rest = (fakeCount - fakes.length).toLocaleString("en-US");
  return `Another ${rest} aren't listed here. These ${fakes.length} are the closest copies, newest first.`;
}

export function strangersSent(count: number, one: string, many: string): string {
  return `${plural(count, one, many)} sent you tiny amounts without looking like one you use. Amounts like these are usually advertising, and you can ignore them.`;
}
