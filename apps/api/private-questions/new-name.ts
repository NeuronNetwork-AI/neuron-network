import { randomBytes } from "node:crypto";

const NAME_BYTES = 32;

export const newName = (): string => randomBytes(NAME_BYTES).toString("base64");
