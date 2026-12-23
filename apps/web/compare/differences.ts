import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import type { Look } from "./browserPage.ts";

const SHOWN_LINES = 8;
const TEXT_SMOOTHING_PIXELS = 100;
const TEXT_SMOOTHING_SHARE = 1 / 10_000;

function differentPixels(before: Buffer, after: Buffer): string[] {
  const [old, now] = [PNG.sync.read(before), PNG.sync.read(after)];
  if (old.width !== now.width || old.height !== now.height) {
    return [`size was ${old.width}x${old.height}, is ${now.width}x${now.height}`];
  }
  const count = pixelmatch(old.data, now.data, undefined, old.width, old.height, {
    threshold: 0.005,
  });
  const allowed = Math.max(TEXT_SMOOTHING_PIXELS, old.width * old.height * TEXT_SMOOTHING_SHARE);
  return count <= allowed ? [] : [`${count} pixels differ`];
}

function differentPictures(before: readonly Buffer[], after: readonly Buffer[]): string[] {
  if (before.length !== after.length) {
    return [`the page was ${before.length} pictures tall, is ${after.length}`];
  }
  return before.flatMap((picture, index) => {
    const now = after[index];
    return now ? differentPixels(picture, now) : [];
  });
}

function missingFrom(lines: readonly string[], others: readonly string[]): string[] {
  const left = [...others];
  return lines.filter((line) => {
    const place = left.indexOf(line);
    if (place >= 0) left.splice(place, 1);
    return place < 0;
  });
}

function differentLines(before: readonly string[], after: readonly string[]): string[] {
  const gone = missingFrom(before, after).map((line) => `- ${line}`);
  const added = missingFrom(after, before).map((line) => `+ ${line}`);
  const moved = before.join("\n") !== after.join("\n") && gone.length + added.length === 0;
  return [
    ...gone.slice(0, SHOWN_LINES),
    ...added.slice(0, SHOWN_LINES),
    ...(moved ? ["the same parts are in another order"] : []),
  ];
}

export function differencesBetween(before: Look, after: Look): string[] {
  return [
    ...differentPictures(before.pictures, after.pictures),
    ...differentLines(before.outline, after.outline),
  ];
}
