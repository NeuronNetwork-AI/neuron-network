import { isRecord } from "../../server/records.ts";
import type { BarDesk } from "./BarDesk.ts";
import { parseReaderProfile } from "./readerProfile.ts";
import type { ReaderProfile } from "./readerProfile.ts";

const TIMEOUT_MS = 10_000;

type Found = { readonly profile: ReaderProfile | null };

async function askProfile(desk: BarDesk, wallet: string): Promise<Found | null> {
  const path = `/feed/profile?wallet=${encodeURIComponent(wallet)}`;
  const response = await desk.server.read({ path, timeoutMs: TIMEOUT_MS });
  const body: unknown = response.ok ? await response.json() : null;
  if (!body && response.status !== 404) return null;
  const isNone = !isRecord(body) || Boolean(body["none"]);
  return { profile: isNone ? null : parseReaderProfile(body) };
}

export function keepProfile(desk: BarDesk, profile: ReaderProfile | null): void {
  const now = Date.now();
  const againAt = now + (profile?.visit.again ?? 0) * 1000;
  desk.change({ profile, againAt, now });
}

export async function loadProfile(desk: BarDesk): Promise<void> {
  const { me, guests, isLoading } = desk.state();
  if (!me || !guests || isLoading) return;
  desk.change({ isLoading: true });
  const found = await askProfile(desk, me.address).catch(() => null);
  if (found && desk.state().me?.address === me.address) keepProfile(desk, found.profile);
  desk.change({ isLoading: false, now: Date.now() });
}

export function checkMyCharacter(desk: BarDesk): void {
  if (desk.state().profile?.character) void loadProfile(desk);
}

export function refreshMyCharacter(desk: BarDesk): void {
  const { me, profile, againAt, isSaving } = desk.state();
  if (document.hidden || !me || !profile?.character) return;
  if (profile.visit.state !== "idle") void loadProfile(desk);
  else if (againAt && !isSaving) desk.change({ now: Date.now() });
}
