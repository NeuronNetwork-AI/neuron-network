import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { SMOLLM2 } from "./sections.ts";

const SMOLLM2_ROWS = [
  tableRow(
    "Weights",
    "362M (dim 960, 32 layers, 15 heads sharing 5 key/value heads, feed-forward 2,560)",
  ),
  tableRow("Vocabulary", "49,152 tokens, a byte-level BPE"),
  tableRow(
    "Context",
    "2,048 positions per story session, its memory kept in 8 accounts of 4 layers each",
  ),
  tableRow(
    "On chain",
    "365,666,711 bytes in 40 accounts: one per layer, the classifier in 6 blocks, and the tables. It's placed in each chain's first block, already locked, so nothing is uploaded",
  ),
  tableRow(
    "Per token, one Step at a time",
    "8 Step transactions to write one, about 7 to read one, and 6 to 7M compute units. Each Step brings only the accounts its next layers read, at most 63 MiB (a transaction may load 64 MiB)",
  ),
  tableRow(
    "Sending",
    "Steps go out without waiting for each other, two blocks' worth in flight, each planned from where the ones before leave the session. A position's first layer reads its token's embedding; while that token is still being picked, the Step brings the whole classifier (which is also the embedding), so it works whatever the token turns out to be. Steps sent past the end of a turn land and do nothing",
  ),
];

export function SmolLm2() {
  return (
    <>
      <Heading section={SMOLLM2} />
      <p>
        <a href="https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct">
          SmolLM2-360M-Instruct
        </a>{" "}
        is Hugging Face&apos;s small chat model (Apache 2.0,{" "}
        <a href="/licenses/NOTICE.txt">notice</a>), trained on general text and tuned to follow
        instructions. It&apos;s 24 times bigger than stories15M and knows far more than
        children&apos;s stories. It&apos;s what the live characters run on. Since December 18 they
        use the model lane, where one transaction asks for a whole answer, and no longer the Steps
        in the table.
      </p>
      <DocsTable rows={SMOLLM2_ROWS} />
      <p>
        Every token it writes on chain matches the host&apos;s integer run. The tests check a
        2,048-position session with three turns, about 1,000 positions, token for token.
      </p>
    </>
  );
}
