export type PageRules = {
  readonly versions: ReadonlyMap<number, ReadonlySet<string>>;
  readonly removed: ReadonlySet<string>;
};
export type WhyNotPage = "removed" | "other-version" | "not-approved";

export function whyNotPage(fingerprint: string, { versions, removed }: PageRules, version: number): WhyNotPage | null {
  if (removed.has(fingerprint)) return "removed";
  if (versions.get(version)?.has(fingerprint)) return null;
  const isInAnotherVersion = [...versions.values()].some((pages) => pages.has(fingerprint));
  return isInAnotherVersion ? "other-version" : "not-approved";
}
