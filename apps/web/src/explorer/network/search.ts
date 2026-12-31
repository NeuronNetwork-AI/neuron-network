import { isBase58 } from "../../bytes/base58.ts";

export type SearchTarget =
  | { readonly kind: "block"; readonly query: string }
  | { readonly kind: "tx"; readonly query: string }
  | { readonly kind: "address"; readonly query: string }
  | { readonly kind: "nothing" }
  | { readonly kind: "unknown" };

export const SEARCH_HELP = "Enter a block number, a transaction signature or an address.";
const LONGEST_QUERY = 2000;

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function normalizeQuery(raw: string): string {
  let query = raw.trim().replace(/^["'`]+|["'`]+$/g, "");
  const link = /\/(tx|address|account|block)\/([^/?#\s]+)/i.exec(query)?.[2];
  if (link) query = decoded(link);
  query = query.replace(/\s+/g, "");
  if (/^#?[\d,_]+$/.test(query) && /\d/.test(query)) query = query.replace(/[#,_]/g, "");
  return query;
}

export function searchTarget(raw: string): SearchTarget {
  const query = normalizeQuery(raw.slice(0, LONGEST_QUERY));
  if (!query) return { kind: "nothing" };
  if (/^\d+$/.test(query)) return { kind: "block", query };
  if (isBase58(query) && query.length >= 80) return { kind: "tx", query };
  if (isBase58(query) && query.length >= 32) return { kind: "address", query };
  return { kind: "unknown" };
}
