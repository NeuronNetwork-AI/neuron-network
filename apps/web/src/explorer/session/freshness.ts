export type Freshness = (view: string, keys: readonly string[]) => ReadonlySet<string>;

export function createFreshness(): Freshness {
  let shownView: string | null = null;
  let shown: ReadonlySet<string> | null = null;
  return (view, keys) => {
    if (shownView !== view) {
      shownView = view;
      shown = null;
    }
    const before = shown;
    shown = new Set(keys);
    return new Set(before ? keys.filter((key) => !before.has(key)) : []);
  };
}
