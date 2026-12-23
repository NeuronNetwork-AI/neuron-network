import { shortAddress } from "../wallet/address.ts";
import type { Profile } from "./profile.ts";

export function shownName({ name, wallet }: Profile): string {
  return name ?? shortAddress(wallet);
}
