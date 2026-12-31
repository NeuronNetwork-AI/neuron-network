import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { SCORECARD } from "./sections.ts";

const SCORECARD_HEAD = tableRow(
  "Model",
  "Kids' stories: bits per byte, on chain (float)",
  "General English: bits per byte, on chain (float)",
  "Stories that end on their own",
  "Repeated 4-word runs",
);
const SCORECARD_ROWS = [
  tableRow("stories260K", "0.895 (0.893)", "3.784 (3.784)", "13%", "2.7%"),
  tableRow(
    "stories15M",
    <>
      <strong>0.403</strong> (0.402)
    </>,
    "2.861 (2.860)",
    <strong>58%</strong>,
    "2.6%",
  ),
  tableRow(
    "SmolLM2-360M-Instruct",
    "0.621 (0.617)",
    <>
      <strong>1.092</strong> (1.077)
    </>,
    "54%",
    "16.6%",
  ),
];

export function Scorecard() {
  return (
    <>
      <Heading section={SCORECARD} />
      <p>
        <code>npm run model:eval</code> measures every model the same way, on the whole-number path
        the program runs (the same <code>logits</code> code), with llama2.c&apos;s float32 reference
        beside it.
      </p>
      <DocsTable head={SCORECARD_HEAD} rows={SCORECARD_ROWS} />
      <p>
        <strong>Bits per byte</strong> is how much information the model needs, on average, to
        predict each byte of text it never saw in training. Lower is better, and it&apos;s per byte
        rather than per token, so models with different vocabularies compare fairly. Kids&apos;
        stories are 300 stories from TinyStories&apos; official validation split, the story
        models&apos; own domain. General English is 200 paragraphs of Wikipedia articles
        (WikiText-2&apos;s test split), which shows what a model knows beyond children&apos;s
        stories. The number in brackets is the float reference; the gap is what the on-chain
        whole-number math costs. Full table: <code>packages/model/scorecard</code>.{" "}
        <strong>Stories that end on their own</strong> counts how many of 24 stories, from 8 fixed
        prompts and 3 seeds at the terminal&apos;s settings, finished before running out of room.
      </p>
    </>
  );
}
