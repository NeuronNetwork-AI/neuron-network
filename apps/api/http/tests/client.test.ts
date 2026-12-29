import test from "node:test";
import assert from "node:assert/strict";
import type { Socket } from "node:net";
import { clientIn, clientOf } from "../index.ts";

const VISITOR = "203.0.113.7";
const MADE_UP = "198.51.100.1";
const SITE = "fd12:9f3a:77b::4";
const SITE_NETWORK = "fd12:9f3a:77b:0::/64";

const from = (remoteAddress: string | undefined, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress } as Socket });

test("a visitor is told apart by the address the site passes on", () => {
  assert.deepEqual(clientIn(from(SITE, { "x-real-ip": VISITOR })), { address: VISITOR, from: "x-real-ip" });
});

for (const proxy of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "10.1.2.3", "::ffff:10.1.2.3", "100.64.0.2", "172.16.0.9", "192.168.1.4", "fd00::1"]) {
  test(`the site's proxy at ${proxy} is believed`, () => {
    assert.equal(clientOf(from(proxy, { "x-real-ip": VISITOR })), VISITOR);
  });
}

for (const stranger of [VISITOR, `::ffff:${VISITOR}`, "172.32.0.1", "100.128.0.1"]) {
  test(`a caller from outside at ${stranger} counts as itself, whatever its headers say`, () => {
    assert.deepEqual(clientIn(from(stranger, { "x-real-ip": MADE_UP, "x-forwarded-for": MADE_UP })), { address: stranger, from: "socket" });
  });
}

test("an address the visitor added in front of the edge's is not believed", () => {
  assert.equal(clientOf(from(SITE, { "x-real-ip": `${MADE_UP}, ${VISITOR}` })), VISITOR);
});

test("addresses of one IPv6 range are one visitor, and another range is another", () => {
  const visitorAt = (address: string) => clientOf(from(SITE, { "x-real-ip": address }));
  for (const same of ["2001:db8:1:2::1", "2001:0DB8:0001:0002:ffff:1:2:3", "2001:db8:1:2:3::"]) assert.equal(visitorAt(same), "2001:db8:1:2::/64");
  assert.equal(visitorAt("2001:db8:1:3::1"), "2001:db8:1:3::/64");
  assert.equal(visitorAt("::1"), "0:0:0:0::/64");
  assert.equal(clientOf(from("2001:db8::7", { "x-real-ip": MADE_UP })), "2001:db8:0:0::/64");
});

test("a forwarded address is never believed, because a visitor can write it", () => {
  assert.equal(clientOf(from(SITE, { "x-forwarded-for": MADE_UP })), SITE_NETWORK);
});

test("an empty header counts for nothing, and a connection already gone is one caller", () => {
  assert.equal(clientOf(from(SITE, { "x-real-ip": " " })), SITE_NETWORK);
  assert.equal(clientOf(from(undefined, { "x-real-ip": VISITOR })), "?");
});
