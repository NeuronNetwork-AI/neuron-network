import type { PrivateSettings } from "../private-questions/index.ts";
import type { Options } from "./options.ts";

export function privateOf(options: Options): PrivateSettings | null {
  const folder = options.variable("PRIVATE_QUESTIONS")?.trim();
  return folder ? { folder } : null;
}
