import { isAddress } from "../wallet/address.ts";

export type ProfileLink =
  | { readonly kind: "unread" | "own" | "broken" }
  | { readonly kind: "theirs"; readonly address: string };

export function profileLink(search: string | null): ProfileLink {
  if (search === null) return { kind: "unread" };
  const asked = new URLSearchParams(search).get("wallet");
  if (!asked) return { kind: "own" };
  const address = asked.trim();
  return isAddress(address) ? { kind: "theirs", address } : { kind: "broken" };
}
