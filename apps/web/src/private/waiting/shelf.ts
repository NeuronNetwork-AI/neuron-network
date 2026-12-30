export type LockedSlip = {
  readonly id: string;
  readonly leftAt: number;
  readonly key: CryptoKey;
  readonly locked: ArrayBuffer;
};

export type Shelf = {
  readonly all: () => Promise<LockedSlip[]>;
  readonly put: (slip: LockedSlip) => Promise<unknown>;
  readonly remove: (id: string) => Promise<unknown>;
};

const DATABASE = "neuron-private";
const SLIPS = "waiting";

function finished<Got>(request: IDBRequest<Got>): Promise<Got> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The browser can't keep this."));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(SLIPS, { keyPath: "id" });
  return finished(opening);
}

async function onShelf<Got>(
  mode: IDBTransactionMode,
  work: (slips: IDBObjectStore) => IDBRequest<Got>,
): Promise<Got> {
  const database = await openDatabase();
  try {
    return await finished(work(database.transaction(SLIPS, mode).objectStore(SLIPS)));
  } finally {
    database.close();
  }
}

export const browserShelf: Shelf = {
  all: () => onShelf<LockedSlip[]>("readonly", (slips) => slips.getAll()),
  put: (slip) => onShelf("readwrite", (slips) => slips.put(slip)),
  remove: (id) => onShelf("readwrite", (slips) => slips.delete(id)),
};
