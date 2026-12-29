import type { IncomingMessage } from "node:http";
import { BlockList, isIPv6 } from "node:net";

const VISITOR_HEADER = "x-real-ip";
const NOT_KNOWN = "?";

const GROUPS = 8;
const NETWORK_GROUPS = 4;

type Caller = Pick<IncomingMessage, "headers" | "socket">;
export type Client = { address: string; from: typeof VISITOR_HEADER | "socket" };

const privateNetwork = new BlockList();
for (const [start, bits] of [["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16]] as const) privateNetwork.addSubnet(start, bits, "ipv4");
privateNetwork.addAddress("::1", "ipv6");
privateNetwork.addSubnet("fc00::", 7, "ipv6");

const isOurProxy = (address: string): boolean => privateNetwork.check(address, isIPv6(address) ? "ipv6" : "ipv4");
const lastOf = (header: string | string[] | undefined): string => String(header ?? "").split(",").at(-1)?.trim() ?? "";

const groupsOf = (part: string): string[] => part.split(":").filter((group) => group !== "");
const isWholeIPv6 = (address: string): boolean => isIPv6(address) && !address.includes(".");

function networkOf(address: string): string {
  const [front = [], back = []] = address.split("::").map(groupsOf);
  const zeros = Array.from({ length: Math.max(0, GROUPS - front.length - back.length) }, () => "0");
  const network = [...front, ...zeros, ...back].slice(0, NETWORK_GROUPS).map((group) => Number.parseInt(group, 16).toString(16));
  return `${network.join(":")}::/64`;
}

const asOneCaller = (address: string): string => (isWholeIPv6(address) ? networkOf(address) : address);

export function clientIn({ headers, socket }: Caller): Client {
  const caller = socket.remoteAddress ?? NOT_KNOWN;
  const passedOn = isOurProxy(caller) ? lastOf(headers[VISITOR_HEADER]) : "";
  return passedOn ? { address: asOneCaller(passedOn), from: VISITOR_HEADER } : { address: asOneCaller(caller), from: "socket" };
}

export const clientOf = (caller: Caller): string => clientIn(caller).address;
