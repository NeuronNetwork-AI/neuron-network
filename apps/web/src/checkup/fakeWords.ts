import type { Fake, TokenNames } from "./report.ts";
import { date, movedWords, span, times } from "./words.ts";

const SAME = {
  both: "Same first and last four characters",
  start: "Same first four characters",
  end: "Same last four characters",
} as const;

export function fakeWords(fake: Fake, tokens: TokenNames): string {
  const sent = `Sent you ${movedWords(fake.dust, tokens)} on ${date(fake.firstAt)}`;
  const after =
    fake.after === null ? "" : `, ${span(fake.after)} after you last dealt with the real one`;
  const inAll = fake.times > 1 ? `, ${times(fake.times)} in all` : "";
  return `${SAME[fake.ends]}. ${sent}${after}${inAll}.`;
}
