const last = new Map<number, Promise<void>>();

export function inTurn(tab: number, work: () => Promise<void>): void {
  const turn = (last.get(tab) ?? Promise.resolve()).then(work, work);
  const forget = (): void => {
    if (last.get(tab) === turn) last.delete(tab);
  };
  last.set(tab, turn);
  void turn.then(forget, forget);
}
