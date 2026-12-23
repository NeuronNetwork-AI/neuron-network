const WINDOW_MS = 10_000;
const CALLS_PER_CLIENT = 300;
const CALLS_IN_TOTAL = 3000;

export type Allowed = (client: string, calls: number) => boolean;

export function allowance({ now = Date.now }: { now?: () => number } = {}): Allowed {
  let use = { window: 0, total: 0, byClient: new Map<string, number>() };
  return (client, calls) => {
    const window = Math.floor(now() / WINDOW_MS);
    if (window !== use.window) use = { window, total: 0, byClient: new Map() };
    const mine = (use.byClient.get(client) ?? 0) + calls;
    if (mine > CALLS_PER_CLIENT || use.total + calls > CALLS_IN_TOTAL) return false;
    use.byClient.set(client, mine);
    use.total += calls;
    return true;
  };
}
