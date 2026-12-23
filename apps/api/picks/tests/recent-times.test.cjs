"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { RecentTimes } = require("../recent-times.ts");

test("a time counts until the window has passed", () => {
  const times = new RecentTimes(1000);
  times.add("a", 5000, 5000);
  times.add("a", 5400, 5400);
  assert.deepEqual(times.of("a", 5999), [5000, 5400]);
  assert.deepEqual(times.of("a", 6000), [5400]);
  assert.deepEqual(times.of("a", 6400), []);
});

test("one key's times aren't another's", () => {
  const times = new RecentTimes(1000);
  times.add("a", 1, 1);
  assert.deepEqual(times.of("b", 1), []);
});

test("a time already past the window, or that is no time, isn't kept", () => {
  const times = new RecentTimes(1000);
  times.add("a", 1, 1001);
  times.add("a", Number.NaN, 1001);
  assert.deepEqual([times.of("a", 1001), times.size], [[], 0]);
});

test("asking about a key takes no memory, so made-up wallets can't fill it", () => {
  const times = new RecentTimes(1000);
  for (let i = 0; i < 100; i++) times.of(`made up ${i}`, 1);
  assert.equal(times.size, 0);
});

test("past 20,000 keys, the ones with nothing recent are let go", () => {
  const times = new RecentTimes(1000);
  for (let i = 0; i < 20_000; i++) times.add(`old ${i}`, 0, 0);
  assert.equal(times.size, 20_000);
  times.add("new", 1000, 1000);
  assert.deepEqual([times.size, times.of("new", 1000)], [1, [1000]]);
});

test("a clean that frees nothing isn't tried again until the keys have doubled, so a long log is read back quickly", () => {
  const times = new RecentTimes(1000);
  for (let i = 0; i <= 20_000; i++) times.add(`early ${i}`, 0, 0);
  for (let i = 0; i < 20_001; i++) times.add(`late ${i}`, 1000, 1000);
  assert.equal(times.size, 40_002);
  times.add("one more", 1000, 1000);
  assert.equal(times.size, 20_002);
});
