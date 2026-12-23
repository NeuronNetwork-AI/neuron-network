import { PNG } from "pngjs";
import { expect, test } from "vite-plus/test";
import { differencesBetween } from "./differences.ts";

const WIDTH = 400;
const HEIGHT = 1_000;
const BACKGROUND = 20;

function lookWith(changed: number, brighterBy: number) {
  const picture = new PNG({ width: WIDTH, height: HEIGHT });
  for (let pixel = 0; pixel < WIDTH * HEIGHT; pixel += 1) {
    const shade = pixel < changed ? BACKGROUND + brighterBy : BACKGROUND;
    picture.data.set([shade, shade, shade, 255], pixel * 4);
  }
  return { pictures: [PNG.sync.write(picture)], outline: [] };
}

const BEFORE = lookWith(0, 0);

test("a few hundred pixels off by a shade nobody can see count as the same", () => {
  expect(differencesBetween(BEFORE, lookWith(400, 2))).toEqual([]);
});

test("a whole area off by that same faint shade is a difference", () => {
  expect(differencesBetween(BEFORE, lookWith(401, 2))).toEqual(["401 pixels differ faintly"]);
});

test("pixels a reader could see are held to the tighter limit", () => {
  expect(differencesBetween(BEFORE, lookWith(100, 10))).toEqual([]);
  expect(differencesBetween(BEFORE, lookWith(101, 10))).toEqual(["101 pixels differ"]);
});

test("a change of three shades already counts as one a reader could see", () => {
  expect(differencesBetween(BEFORE, lookWith(101, 3))).toEqual(["101 pixels differ"]);
});
