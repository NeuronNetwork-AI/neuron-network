export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;

export const LIMITS = {
  aheadMs: MINUTE_MS,
  passMs: 24 * HOUR_MS,
  recheckMs: 10 * MINUTE_MS,
  retryMs: 20_000,
  graceMs: HOUR_MS,
  priceMs: MINUTE_MS,
  clientPer10Min: 10,
  lookupsPerMin: 120,
  lenderLookupsPerMin: 240,
  lenderAgeMs: 20_000,
  perWallet: 5,
  passesMax: 20_000,
  meanMs: 24 * HOUR_MS,
  locksMax: 100_000,
};

export type Limits = typeof LIMITS;
