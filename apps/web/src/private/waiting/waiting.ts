import type { Slip } from "../../../../../packages/private-question/ask/index.ts";
import { holdInThisTab } from "./hold.ts";
import type { Hold, Release } from "./hold.ts";
import { browserShelf } from "./shelf.ts";
import type { LockedSlip, Shelf } from "./shelf.ts";

export type Place = {
  readonly keep: (slip: Slip) => Promise<void>;
  readonly forget: () => Promise<void>;
};
export type LeftQuestion = {
  readonly slip: Slip;
  readonly question: string;
  readonly place: Place;
};
export type Waiting = {
  readonly newPlace: () => Place;
  readonly find: () => Promise<LeftQuestion | null>;
};

const DAY_MS = 86_400_000;
const LOCK = { name: "AES-GCM", iv: new Uint8Array(12) };

const slips = () => import("../../../../../packages/private-question/ask/index.ts");

async function lockSlip(id: string, slip: Slip): Promise<LockedSlip> {
  const { writeSlip } = await slips();
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  const locked = await crypto.subtle.encrypt(LOCK, key, writeSlip(slip));
  return { id, leftAt: Date.now(), key, locked };
}

async function openSlip({ key, locked }: LockedSlip) {
  const { readSlip, talkIn } = await slips();
  const slip = readSlip(new Uint8Array(await crypto.subtle.decrypt(LOCK, key, locked)));
  return { slip, question: talkIn(slip).question };
}

type Held = { readonly id: string; readonly held: Release | null };

function placeOn(shelf: Shelf, hold: Hold, { id, held }: Held): Place {
  let release = held;
  const keep = async (slip: Slip) => {
    release ??= await hold(id);
    await shelf.put(await lockSlip(id, slip));
  };
  const forget = async () => {
    await shelf.remove(id);
    release?.();
  };
  return { keep, forget };
}

export function waitingOn(shelf: Shelf, hold: Hold): Waiting {
  const pickUp = async (left: LockedSlip): Promise<LeftQuestion | null> => {
    const release = await hold(left.id);
    if (!release) return null;
    const place = placeOn(shelf, hold, { id: left.id, held: release });
    const opened = Date.now() - left.leftAt < DAY_MS && (await openSlip(left).catch(() => null));
    if (opened) return { ...opened, place };
    await place.forget();
    return null;
  };

  const find = async () => {
    for (const left of await shelf.all()) {
      const found = await pickUp(left);
      if (found) return found;
    }
    return null;
  };

  return { newPlace: () => placeOn(shelf, hold, { id: crypto.randomUUID(), held: null }), find };
}

export const waitingInBrowser = waitingOn(browserShelf, holdInThisTab);
