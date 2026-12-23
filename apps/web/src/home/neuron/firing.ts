import { AT_REST, pulseAt } from "../actionPotential.ts";
import { NEIGHBOURS } from "./neighbours.ts";

const NEIGHBOUR_LEAD_MS = 1950;
const CROSSING_MS = 950;
const TOO_SOON_MS = 1600;
const FLASH_MS = 1400;
const REST_BETWEEN_MS = 6500;
const WORD_SHOWN_MS = 2800;
const WORD_ARRIVES_AT = 0.92;
const NEIGHBOUR_PULSE_MS = 2600;

export type Crossing = { readonly from: number; readonly depart: number };

export type Firing = {
  pulseStart: number;
  lastFire: number;
  crossing: Crossing | null;
  mainAt: number;
  word: string | null;
  wordUntil: number;
  flashUntil: number;
  turn: number;
  readonly neighbourFiredAt: number[];
};

export type FireSignal = {
  readonly isForced: boolean;
  readonly canRelay: boolean;
  readonly word?: string | null;
};

export function atRest(): Firing {
  return {
    pulseStart: -1e9,
    lastFire: 0,
    crossing: null,
    mainAt: 0,
    word: null,
    wordUntil: 0,
    flashUntil: 0,
    turn: 0,
    neighbourFiredAt: NEIGHBOURS.map(() => 0),
  };
}

function relay(firing: Firing, now: number): void {
  const from = firing.turn++ % NEIGHBOURS.length;
  firing.neighbourFiredAt[from] = now;
  firing.crossing = { from, depart: now + NEIGHBOUR_LEAD_MS };
  firing.mainAt = now + NEIGHBOUR_LEAD_MS + CROSSING_MS;
}

export function fire(firing: Firing, now: number, signal: FireSignal): void {
  if (signal.word) firing.word = signal.word;
  if (signal.isForced) {
    firing.pulseStart = now;
    firing.lastFire = now;
    return;
  }
  if (firing.crossing || firing.mainAt || now - firing.pulseStart < TOO_SOON_MS) return;
  firing.lastFire = now;
  if (signal.canRelay) relay(firing, now);
  else firing.pulseStart = now;
}

export function isDueToFire(firing: Firing, now: number): boolean {
  return now - firing.lastFire > REST_BETWEEN_MS;
}

export function arrive(firing: Firing, now: number): void {
  if (!firing.mainAt || now < firing.mainAt) return;
  firing.pulseStart = firing.mainAt;
  firing.mainAt = 0;
  firing.crossing = null;
  firing.flashUntil = now + FLASH_MS;
}

export function isIncoming(firing: Firing, now: number): boolean {
  return firing.crossing !== null && now >= firing.crossing.depart - 150;
}

export function outputChange(firing: Firing, now: number): { word: string | null } | null {
  let change: { word: string | null } | null = null;
  if (firing.word && pulseAt(now, firing.pulseStart) > WORD_ARRIVES_AT) {
    change = { word: firing.word };
    firing.word = null;
    firing.wordUntil = now + WORD_SHOWN_MS;
  }
  if (firing.wordUntil && now > firing.wordUntil) {
    change = { word: null };
    firing.wordUntil = 0;
  }
  return change;
}

export function neighbourPulse(firing: Firing, index: number, now: number): number {
  const firedAt = firing.neighbourFiredAt[index];
  if (firedAt && now - firedAt < NEIGHBOUR_PULSE_MS) return pulseAt(now, firedAt);
  const phase = NEIGHBOURS[index]?.phase ?? 0;
  return pulseAt((now + phase * 1000) % 9000, 0);
}

export function isStirring(firing: Firing, now: number): boolean {
  const pulse = pulseAt(now, firing.pulseStart);
  return Boolean(firing.crossing || firing.mainAt || firing.wordUntil || pulse > AT_REST);
}
