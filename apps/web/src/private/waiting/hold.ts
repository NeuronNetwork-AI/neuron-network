export type Release = () => void;
export type Hold = (id: string) => Promise<Release | null>;

export const holdInThisTab: Hold = (id) =>
  new Promise((resolve, reject) => {
    const whileHeld = (lock: Lock | null) => {
      if (lock) return new Promise<void>((release) => resolve(release));
      resolve(null);
      return undefined;
    };
    navigator.locks.request(`neuron-private-${id}`, { ifAvailable: true }, whileHeld).catch(reject);
  });
