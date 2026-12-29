export type DeviceStorage = {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
};

function unlessBlocked<Value>(access: () => Value, blocked: Value): Value {
  try {
    return access();
  } catch {
    return blocked;
  }
}

export function deviceStorage(storage: () => Storage): DeviceStorage {
  return {
    read: (key) => unlessBlocked(() => storage().getItem(key), null),
    write: (key, value) => unlessBlocked(() => storage().setItem(key, value), undefined),
    remove: (key) => unlessBlocked(() => storage().removeItem(key), undefined),
  };
}
