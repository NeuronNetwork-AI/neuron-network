import { PrivateQuestionError } from "../errors.ts";
import type { Listing } from "./service.ts";

const MOST_CHANGED_MEANWHILE = 0.05;

export const isNearlyAll = (count: number, all: number): boolean => all - count <= Math.max(1, Math.floor(all * MOST_CHANGED_MEANWHILE));

function inBoth(one: Listing, other: Listing): Listing | null {
  const same = new Map([...one].filter(([address, digest]) => other.get(address) === digest));
  return isNearlyAll(same.size, Math.max(one.size, other.size)) ? same : null;
}

export function agreedBy(listings: readonly Listing[]): Listing {
  if (listings.length < 2) throw new PrivateQuestionError("too-few-services");
  for (const [at, one] of listings.entries()) {
    for (const other of listings.slice(at + 1)) {
      const agreed = inBoth(one, other);
      if (agreed !== null) return agreed;
    }
  }
  throw new PrivateQuestionError("services-disagree");
}
