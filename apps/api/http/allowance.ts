const WINDOW_MS = 10_000;
const SITE_WIDE: Most = { perClient: 300, total: 3000 };

export type Allowed = (client: string, calls: number) => boolean;
export type Most = { readonly perClient: number; readonly total: number };

export function allowance({ now = Date.now, most = SITE_WIDE }: { now?: () => number; most?: Most } = {}): Allowed {
  let use = { window: 0, total: 0, byClient: new Map<string, number>() };
  return (client, calls) => {
    const window = Math.floor(now() / WINDOW_MS);
    if (window !== use.window) use = { window, total: 0, byClient: new Map() };
    const mine = (use.byClient.get(client) || 0) + calls;
    if (mine > most.perClient || use.total + calls > most.total) return false;
    use.byClient.set(client, mine);
    use.total += calls;
    return true;
  };
}
