export type Route =
  | { readonly name: "home" }
  | { readonly name: "block" | "tx" | "address"; readonly arg: string };

function decoded(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export function parseRoute(hash: string): Route | null {
  const [, name = "", part = ""] = (hash.replace(/^#/, "") || "/").split("/");
  if (name !== "block" && name !== "tx" && name !== "address") return { name: "home" };
  const arg = decoded(part);
  return arg === null ? null : { name, arg };
}
