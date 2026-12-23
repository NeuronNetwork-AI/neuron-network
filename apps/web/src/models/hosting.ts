export type Hosting = {
  readonly text: string;
  readonly kind: "unknown" | "none" | "some";
};

export function counted(count: number, word: string): string {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

export function hostingOf(hosts: number | null): Hosting {
  if (hosts === null) return { text: "Machines not counted right now", kind: "unknown" };
  if (hosts === 0) return { text: "No machine hosts it now", kind: "none" };
  const verb = hosts === 1 ? "hosts" : "host";
  return { text: `${counted(hosts, "machine")} ${verb} it now`, kind: "some" };
}
