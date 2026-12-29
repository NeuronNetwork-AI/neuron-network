import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { API } from "./sections.ts";

const API_HEAD = tableRow("Call", "Gives");
const API_ROWS = [
  tableRow(
    <code>lane.models()</code>,
    <>
      The chain&apos;s live models: <code>address</code>, <code>readPrice</code>,{" "}
      <code>writePrice</code>, <code>context</code>, <code>vocab</code>, <code>bos</code>,{" "}
      <code>liveSlot</code>.
    </>,
  ),
  tableRow(
    <code>{"lane.open(address, { sampling, id })"}</code>,
    "A conversation with that model. Nothing is sent until the first question.",
  ),
  tableRow(
    <code>{"conversation.ask(question, { maxNew, onText })"}</code>,
    <>
      Once the answer is in a block: <code>text</code>, <code>tokens</code>,{" "}
      <code>conversation</code> (its address), <code>slot</code> (the block that recorded it),{" "}
      <code>askSignature</code> (the transaction that asked; the node writes the answer into the
      block itself, so there is no separate transaction of the answer to link) and{" "}
      <code>ended</code>. <code>onText</code> gets the words as the node writes them, before they
      are in a block. A question is text, or an array of word ids.
    </>,
  ),
  tableRow(
    <code>conversation.end()</code>,
    <>
      Closes the conversation. <code>returnedLamports</code> is what it held (its rent, its balance
      and any fee not used), and it goes back to the wallet.
    </>,
  ),
];

export function PackageCalls() {
  return (
    <>
      <Heading section={API} />
      <DocsTable head={API_HEAD} rows={API_ROWS} />
      <p>
        Link the answer in the <a href="/explorer/">explorer</a> by the conversation&apos;s address
        and the block&apos;s number.
      </p>
    </>
  );
}
