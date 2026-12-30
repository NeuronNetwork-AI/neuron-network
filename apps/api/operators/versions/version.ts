const VERSION = /^(?:neuron-node )?(\d{1,9}\.\d{1,9}\.\d{1,9})$/;

export const versionIn = (software: unknown): string | null => (typeof software === "string" ? (VERSION.exec(software)?.[1] ?? null) : null);

export function isOlder(one: string, other: string): boolean {
  const others = other.split(".").map(Number);
  const steps = one.split(".").map((part, at) => Number(part) - (others[at] ?? 0));
  return (steps.find((step) => step !== 0) ?? 0) < 0;
}
