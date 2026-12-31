import { expect, test } from "vite-plus/test";
import { base64, bytes } from "./testing/bytes.ts";
import { fromHex, idlOf, sampleFields, SHOWN, typeFields } from "./testing/idlData.ts";
import { openOldPage } from "./testing/oldPage.ts";
import { readingOf } from "./testing/reading.ts";
import { pairs } from "./testing/shownText.ts";
import { SIGNATURE, transaction } from "./testing/transactions.ts";
import { readTransaction } from "./reads/transaction.ts";
import { shownArgs } from "./words/shownValue.ts";

function oldEvents(view: Element) {
  const folded = [...view.querySelectorAll("details")].find((each) =>
    each.querySelector("summary")?.textContent?.startsWith("Neuron events"),
  );
  return [...(folded?.querySelectorAll(":scope > .ix") ?? [])].map((card) => ({
    head: card.querySelector(".ix__head")?.textContent ?? "",
    rows: [...card.querySelectorAll(":scope > dl > dt")].map((label) => [
      label.textContent ?? "",
      label.nextElementSibling?.textContent ?? "",
    ]),
  }));
}

const CPI_TAG = "e445a52e51cb9a1d";

test.each(SHOWN)("shows every %s event as the old page does", async (program) => {
  const idl = idlOf(program);
  const events = [...idl.events].map(([tag, name]) =>
    bytes(fromHex(tag), sampleFields(typeFields(name, idl), idl)),
  );
  const logs = [
    `Program ${idl.address} invoke [1]`,
    ...events.map((data) => `Program data: ${base64(data)}`),
    `Program ${idl.address} success`,
  ];
  const inner = events.map((data) => ({
    program: idl.address,
    data: bytes(fromHex(CPI_TAG), [...data]),
  }));
  const sent = transaction({ instructions: [{ program: idl.address }], logs, inner });
  const script = { methods: { getTransaction: sent } };

  const old = oldEvents(await openOldPage(script, `#/tx/${SIGNATURE}`));
  const reading = await readingOf(script);
  const report = await readTransaction(reading, SIGNATURE);
  const now = report.events.map((event) => ({
    head: `${event.name} ${event.program}`,
    rows: pairs(shownArgs(event.fields, { directory: reading.known.directory })),
  }));

  expect(old).toHaveLength(events.length * 2);
  expect(now).toEqual(old);
});
