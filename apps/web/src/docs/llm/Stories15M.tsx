import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { STORIES15M } from "./sections.ts";

const STORIES15M_ROWS = [
  tableRow("Weights", "15.2M (dim 288, 6 layers, 6 heads, feed-forward 768)"),
  tableRow(
    "Vocabulary",
    <>
      32,000 tokens: Meta&apos;s Llama 2 tokenizer (<a href="/licenses/NOTICE.txt">notice</a>)
    </>,
  ),
  tableRow("Context", "Up to 256 tokens"),
  tableRow(
    "On chain",
    "15,955,601 bytes in two accounts (a Solana account holds at most 10 MiB): the model account and one part",
  ),
  tableRow(
    "Upload",
    "271 transactions and about 10 seconds on a live node, sealing and locking included (the rollup admits 64 KiB transactions)",
  ),
  tableRow("Per token", "2.07M CU, 1.8 transactions; about 30 tokens a second, 17 per block"),
];

export function Stories15M() {
  return (
    <>
      <Heading section={STORIES15M} />
      <p>
        <a href="https://huggingface.co/karpathy/tinyllamas">stories15M</a>, from the same family
        and license, is 58 times bigger and writes much better stories. The live characters ran on
        it before v2.
      </p>
      <DocsTable rows={STORIES15M_ROWS} />
      <p>
        Most of a token&apos;s cost is the per-element work between the matrix multiplies
        (rescaling, normalizing, activations), which runs in bytecode across vectors of 288 and 768.
        Moving it into native operations is the next speedup. It can&apos;t run on Solana as it is:
        picking a token from 32,000 takes more compute than one transaction allows there, and its
        deposit would be about 41 SOL at the rent on 2026-12-16 (2,575 lamports a byte). A later
        model for Solana&apos;s main network will be one we train ourselves (see{" "}
        <a href="#next">Next</a>).
      </p>
    </>
  );
}
