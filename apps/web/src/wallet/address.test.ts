import { expect, test } from "vite-plus/test";
import { isAddress, shortAddress } from "./address.ts";

test("a long address is shortened to its two ends", () => {
  expect(shortAddress("7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz")).toBe("7xKp…3fQz");
});

test("a text of twelve characters is left whole", () => {
  expect(shortAddress("abcdefghijkl")).toBe("abcdefghijkl");
});

test("a text with a character addresses never use is not an address", () => {
  expect(isAddress("0xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz")).toBe(false);
});
