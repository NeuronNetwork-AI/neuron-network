import { expect, test } from "vite-plus/test";
import { readAddress } from "./reads/address.ts";
import { address } from "./testing/bytes.ts";
import { accountMethods } from "./testing/fakeAccounts.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { noPause, readingOf } from "./testing/reading.ts";
import { textOf } from "./words/parts.ts";

test("says an account that isn't there is missing, as the old page does", async () => {
  const methods = { ...accountMethods({}), getSignaturesForAddress: [] };
  const view = await openOldPage({ methods }, `#/address/${address(7)}`);

  const report = await readAddress(await readingOf({ methods }), address(7), noPause);

  if (report.kind !== "absent") throw new Error("the account was found");
  expect(textsOf(view, "main p")).toContain(textOf(report.sentence));
});
