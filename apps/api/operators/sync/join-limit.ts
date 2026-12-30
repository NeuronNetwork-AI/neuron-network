export type JoinLimit = { open: (address: string, now?: number) => boolean; count: (address: string, now?: number) => void };

export function joinLimit({ perAddress = 5, windowMs = 60 * 60 * 1000, most = 10_000 } = {}): JoinLimit {
  const seen = new Map<string, { since: number; count: number }>();
  const live = (address: string, now: number) => {
    const entry = seen.get(address);
    if (entry && now - entry.since >= windowMs) seen.delete(address);
    return seen.get(address);
  };
  return {
    open(address, now = Date.now()) {
      const entry = live(address, now);
      return !entry || entry.count < perAddress;
    },
    count(address, now = Date.now()) {
      const entry = live(address, now);
      if (entry) {
        entry.count += 1;
        return;
      }
      for (const [a, e] of seen) if (now - e.since >= windowMs) seen.delete(a);
      for (const oldest of seen.keys()) {
        if (seen.size < most) break;
        seen.delete(oldest);
      }
      seen.set(address, { since: now, count: 1 });
    },
  };
}
