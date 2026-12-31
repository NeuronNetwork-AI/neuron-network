import type { DeviceStorage } from "../page/deviceStorage.ts";
import { isAddress } from "./address.ts";

export const NAME_KEY = "neuron.wallet";
export const ADDRESS_KEY = "neuron.wallet.address";

export class WalletMemory {
  readonly #storage: DeviceStorage;

  constructor(storage: DeviceStorage) {
    this.#storage = storage;
  }

  name(): string | null {
    return this.#storage.read(NAME_KEY);
  }

  returningAddress(): string | null {
    const address = this.#storage.read(ADDRESS_KEY);
    return this.name() && address && isAddress(address) ? address : null;
  }

  rememberName(name: string): void {
    this.#storage.write(NAME_KEY, name);
  }

  rememberAddress(address: string): void {
    this.#storage.write(ADDRESS_KEY, address);
  }

  forgetAddress(): void {
    this.#storage.remove(ADDRESS_KEY);
  }

  forget(): void {
    this.#storage.remove(NAME_KEY);
    this.forgetAddress();
  }
}
