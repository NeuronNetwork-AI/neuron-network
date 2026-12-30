type Fire = (word: string | null) => void;

export type Signals = {
  readonly onFire: (handle: Fire) => () => void;
  readonly fire: Fire;
};

export function createSignals(): Signals {
  const handlers = new Set<Fire>();
  return {
    onFire: (handle) => {
      handlers.add(handle);
      return () => void handlers.delete(handle);
    },
    fire: (word) => handlers.forEach((handle) => handle(word)),
  };
}
