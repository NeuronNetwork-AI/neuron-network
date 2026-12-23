import { registerHooks } from "node:module";

const fileUrl = (file: string): string => new URL(file, import.meta.url).href;
const HERE = fileUrl("./");
const SERVER = fileUrl("../../");
const STAND_INS = new Map([
  [fileUrl("../../../../packages/model-client/index.cjs"), fileUrl("./model-client.ts")],
  [fileUrl("../../../../packages/lane-client/lane.ts"), fileUrl("./lane-client.ts")],
]);

const isTheServers = (file = ""): boolean => file.startsWith(SERVER) && !file.startsWith(HERE);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const found = nextResolve(specifier, context);
    const standIn = isTheServers(context.parentURL) ? STAND_INS.get(found.url) : undefined;
    return standIn ? { ...found, url: standIn, format: "module-typescript" } : found;
  },
});
