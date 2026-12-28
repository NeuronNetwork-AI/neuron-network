import test from "node:test";
import assert from "node:assert/strict";
import type { CharacterSheet } from "../character.ts";
import { Guests } from "../guests.ts";
import type { GuestStatus } from "../guests.ts";
import { found } from "../../../../tests/shared/found.ts";

type Limits = NonNullable<ConstructorParameters<typeof Guests>[0]["limits"]>;
type Status = { state: GuestStatus["state"]; turns?: number; staying?: true; last?: Extract<GuestStatus, { state: "idle" }>["last"] };

const CAME = "2026-12-12T00:00:00.000Z";
const sheet = (name: string): CharacterSheet => ({ name, trait: "shy", type: "cat", love: "the moon" });

function make(limits: Limits = {}) {
  const guests = new Guests({ castNames: ["Lily", "Ben"], loves: ["the moon"], limits, now: () => Date.parse(CAME), onWelcomed: () => {}, onLeft: () => {}, onSaid: () => {} });
  const join = (wallet: string, name: string) => guests.join(wallet, guests.characterFrom(sheet(name)), null);
  const comesBack = (wallet: string, name = "Mia") => guests.bringBack({ wallet, character: guests.characterFrom(sheet(name)), by: null, since: CAME });
  return { guests, join, comesBack };
}
const inStory = (guests: Guests) => guests.listing().map(({ wallet }) => wallet);
const statusOf = (guests: Guests, wallet: string): Status => guests.status(wallet);

test("a reader can change a character in the story while the line is full", () => {
  const { guests, join, comesBack } = make({ waitingMax: 1 });
  comesBack("walletA", "Mia");
  join("walletB", "Tom");
  assert.throws(() => join("walletC", "Kit"), { code: "full" });

  join("walletA", "Pip");

  assert.equal(guests.status("walletA").state, "waiting");
});

test("a friend's welcome that comes up empty is not tried again", () => {
  const { guests, join } = make();
  join("walletA", "Mia");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Mia came to the park." });
  guests.wrote({ n: 2, who: "Mia", line: "Hello!" });
  assert.equal(guests.turn(1)?.step, "answered");

  guests.passed();

  assert.equal(guests.turn(1), null);
  assert.equal(statusOf(guests, "walletA").staying, true);
});

test("characters brought back after an update make room like any other", () => {
  const { guests, comesBack } = make({ stayMax: 2 });
  for (const wallet of ["walletA", "walletB", "walletC"]) comesBack(wallet);
  assert.deepEqual(inStory(guests), ["walletB", "walletC"]);
});

test("the next in line waits at least the turn being told, however many wait", () => {
  const { guests, join } = make({ busyAt: 2 });
  join("walletA", "Mia");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Mia came to the park." });
  guests.wrote({ n: 2, who: "Mia", line: "Hello!" });
  join("walletB", "Tom");
  join("walletC", "Kit");
  assert.equal(guests.turn(1)?.step, "answered");
  assert.equal(statusOf(guests, "walletB").turns, 1);
});

test("the wallet whose character left longest ago is forgotten first", () => {
  const { guests, join } = make({ doneKept: 2 });
  for (const wallet of ["walletA", "walletB", "walletA", "walletC"]) {
    join(wallet, "Mia");
    guests.turn(1);
    guests.wrote({ n: 1, line: "Mia came to the park." });
    guests.wrote({ n: 2, who: "Mia", line: "Hello!" });
    guests.wrote({ n: 3, who: "Ben", line: "Welcome, Mia!" });
    guests.leave(wallet, "changed");
  }
  assert.equal(statusOf(guests, "walletA").last?.name, "Mia");
  assert.equal(statusOf(guests, "walletB").last, null);
});

test("a character welcomed as a new chapter began plays in that chapter", () => {
  const { guests, join } = make();
  join("walletA", "Mia");
  guests.turn(1);
  guests.wrote({ n: 1, line: "Mia came to the park." });
  guests.wrote({ n: 2, who: "Mia", line: "Hello!" });
  guests.playing(2);
  guests.turn(2);
  guests.wrote({ n: 3, who: "Ben", line: "Welcome, Mia!" });
  assert.deepEqual(guests.playing(2).map(({ guest }) => guest.name), ["Mia"]);
});

test("the latest two hundred characters that left are saved", () => {
  const { guests, comesBack } = make();
  for (let i = 0; i < 201; i++) {
    comesBack(`wallet${i}`);
    guests.leave(`wallet${i}`, "full");
  }
  const done = found(guests.toJSON().done);
  assert.deepEqual([done.length, done[0]?.wallet, done[199]?.wallet], [200, "wallet1", "wallet200"]);
});
