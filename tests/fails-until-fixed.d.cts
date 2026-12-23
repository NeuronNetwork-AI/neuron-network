export function failsUntilFixed<Args extends unknown[]>(bug: string, body: (...args: Args) => unknown): (...args: Args) => Promise<void>;
