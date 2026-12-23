import type { Options } from "./options.ts";

const PORT = 4174;
const PORT_MOST = 65_535;
const HOST = "127.0.0.1";
const EVERY_ADDRESS = "";

export type WebSettings = { host: string; port: number; origins: string[] };

function portOf(options: Options): number {
  const given = options.either("port", "PORT");
  const port = Number(given ?? PORT);
  if (!Number.isInteger(port) || port < 0 || port > PORT_MOST) throw new Error(`PORT or --port is a whole number from 0 to ${PORT_MOST}, not ${given}`);
  return port;
}

export function webOf(options: Options, { serves }: { serves: boolean }): WebSettings {
  const host = options.either("host", "FEED_HOST") ?? HOST;
  return {
    host: host === true ? EVERY_ADDRESS : host,
    port: serves ? portOf(options) : PORT,
    origins: (options.variable("FEED_ORIGINS") ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
  };
}
