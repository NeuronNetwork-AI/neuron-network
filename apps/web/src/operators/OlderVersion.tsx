import type { Running } from "./version.ts";

export function OlderVersion({ machine }: { readonly machine: Running | null }) {
  if (!machine?.old) return null;
  return <span className="older">Older version {machine.software}</span>;
}
