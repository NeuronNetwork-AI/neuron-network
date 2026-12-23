import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { MODELS, MODEL } from "./sections.ts";

const MODEL_ROWS = [
  tableRow(
    "Weights",
    "260K (dim 64, 5 layers, 8 heads sharing 4 key/value heads, feed-forward 172)",
  ),
  tableRow("Vocabulary", "512 tokens, which keeps the classifier small"),
  tableRow("Context", "Up to 512 tokens, set per session"),
  tableRow(
    "On chain",
    "313,751 bytes: int8 weights plus scales, RoPE tables and the vocabulary (the feed-forward is padded from 172 to 176 with zero weights, which computes the same function and keeps every matmul in 8-column blocks)",
  ),
];

function ModelsSection() {
  return (
    <>
      <Heading section={MODELS} />
      <p>
        A locked model never changes; that&apos;s what lets anyone check every word. So the model
        gets better by new versions, each locked with its own fingerprint and measured the same way
        (<a href="#scorecard">scorecard</a>). None of them is a large language model yet. v0 is the
        model on Solana. v1 and v2 are bigger open models: v2 runs on Neuron Network today, and v1
        ran there before it, on the way to <a href="#next">our LLM</a>.
      </p>
    </>
  );
}

function ModelSection() {
  return (
    <>
      <Heading section={MODEL} />
      <p>
        v0 is{" "}
        <a href="https://huggingface.co/karpathy/tinyllamas/tree/main/stories260K">stories260K</a>{" "}
        from Andrej Karpathy&apos;s llama2.c (MIT license), trained on the TinyStories dataset.
        It&apos;s a small model with the same architecture as Llama: RMSNorm, rotary position
        embeddings, grouped-query attention and a SwiGLU feed-forward.
      </p>
      <DocsTable rows={MODEL_ROWS} />
      <p>
        <code>packages/model/scripts/fetch.sh</code> downloads the checkpoint and checks its
        SHA-256. The host tools reproduce llama2.c&apos;s reference output word for word in float,
        then convert it to the on-chain format.
      </p>
    </>
  );
}

export function Models() {
  return (
    <>
      <ModelsSection />
      <ModelSection />
    </>
  );
}
