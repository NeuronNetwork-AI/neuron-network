import { registerHooks } from "node:module";
import { REPLACED } from "./replaced.ts";

const fileUrl = (file: string): string => new URL(file, import.meta.url).href;
const HERE = fileUrl("./");
const SERVER = fileUrl("../../");
const STAND_INS = new Map(Object.entries(REPLACED).map(([file, standIn]) => [fileUrl(`../../../../${file}`), fileUrl(`./${standIn}`)]));

const isTheServers = (file = ""): boolean => file.startsWith(SERVER) && !file.startsWith(HERE);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const found = nextResolve(specifier, context);
    const standIn = isTheServers(context.parentURL) ? STAND_INS.get(found.url) : undefined;
    return standIn ? { ...found, url: standIn } : found;
  },
});
