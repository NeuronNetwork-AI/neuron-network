import type { IncomingMessage } from "node:http";
import { BlockList, isIPv6 } from "node:net";

const VISITOR_HEADER = "x-real-ip";
const NOT_KNOWN = "?";

type Caller = Pick<IncomingMessage, "headers" | "socket">;
export type Client = { address: string; from: typeof VISITOR_HEADER | "socket" };

const privateNetwork = new BlockList();
for (const [start, bits] of [["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16]] as const) privateNetwork.addSubnet(start, bits, "ipv4");
privateNetwork.addAddress("::1", "ipv6");
privateNetwork.addSubnet("fc00::", 7, "ipv6");

const isOurProxy = (address: string): boolean => privateNetwork.check(address, isIPv6(address) ? "ipv6" : "ipv4");
const lastOf = (header: string | string[] | undefined): string => String(header ?? "").split(",").at(-1)?.trim() ?? "";

export function clientIn({ headers, socket }: Caller): Client {
  const caller = socket.remoteAddress ?? NOT_KNOWN;
  const passedOn = isOurProxy(caller) ? lastOf(headers[VISITOR_HEADER]) : "";
  return passedOn ? { address: passedOn, from: VISITOR_HEADER } : { address: caller, from: "socket" };
}

export const clientOf = (caller: Caller): string => clientIn(caller).address;
