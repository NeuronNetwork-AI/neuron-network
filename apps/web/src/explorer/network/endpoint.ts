import { readUrl } from "../../server/readUrl.ts";

export const LOCAL_ROLLUP = "http://127.0.0.1:8999";
export const LOCAL_VALIDATOR = "http://127.0.0.1:8899";
export const DEVNET = "https://api.devnet.solana.com";
const LOCAL_LIVE = "http://127.0.0.1:4174/rpc";
const LOCAL_HOSTS = ["localhost", "127.0.0.1", ""];

export type Place = { readonly hostname: string; readonly origin: string; readonly search: string };

export function liveEndpoint({ hostname, origin }: Place): string {
  return LOCAL_HOSTS.includes(hostname) ? LOCAL_LIVE : `${origin}/rpc`;
}

export function isLocalUrl(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url);
}

export function hasCredentials(url: string): boolean {
  const parsed = readUrl(url);
  return !parsed || Boolean(parsed.search || parsed.username || parsed.password);
}

function withoutSecrets(url: string): string {
  return url
    .replace(/^https?:\/\//, "")
    .replace(/[?#].*$/, "")
    .replace(/^[^/]*@/, "");
}

export function labelFor(url: string, live: string): string {
  const labels: Readonly<Record<string, string>> = {
    [LOCAL_ROLLUP]: "Neuron Network on this computer",
    [LOCAL_VALIDATOR]: "Validator on this computer",
    [DEVNET]: "Solana devnet",
    [live]: "Neuron Network",
  };
  return labels[url] || withoutSecrets(url);
}

export function networkName(endpoint: string, live: string): string {
  if (endpoint === live) return "Neuron Network";
  return endpoint === DEVNET ? "Solana devnet" : labelFor(endpoint, live);
}

export function refreshEveryMs(endpoint: string, live: string): number {
  if (isLocalUrl(endpoint)) return 3000;
  return endpoint === live ? 5000 : 30000;
}
