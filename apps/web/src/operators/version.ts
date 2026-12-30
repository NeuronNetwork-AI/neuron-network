const VERSION = /^(?:neuron-node )?(\d+\.\d+\.\d+)$/;

export type Running = {
  readonly software: string | null;
  readonly old: boolean;
};

export function versionOf(software: unknown): string | null {
  return typeof software === "string" ? (VERSION.exec(software)?.[1] ?? null) : null;
}

export function versionFact({ software, old }: Running): string {
  if (software === null) return "Not known";
  return old ? `${software}, a newer one is out` : software;
}
