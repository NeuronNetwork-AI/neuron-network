import { num, plural, shortened } from "../format/numbers.ts";
import { LLM_DEVNET, LLM_DEVNET_MODEL, LLM_DEVNET_STORY } from "../programs/labels.ts";
import type { ModelHomeReport } from "./ModelStatus.tsx";

type CardProps = { address: string; name: string; value: string; desc: string };

function Card({ address, name, value, desc }: CardProps) {
  return (
    <a className="ex-card" href={`#/address/${address}`}>
      <span className="ex-card__k">{name}</span>
      <strong>{value}</strong>
      <span className="ex-card__desc">{desc}</span>
      <span className="mono">{shortened(address, 6)}</span>
    </a>
  );
}

function modelCard(model: ModelHomeReport["model"]) {
  if (!model) {
    return { value: "Not found here", desc: "The model's account isn't on this network." };
  }
  if (model.locked) {
    const desc = "The weights. Locked, so nobody can change them.";
    return { value: `Locked · ${num(model.size)} bytes`, desc };
  }
  const desc = "The weights, still uploading. They're locked once the upload finishes.";
  return { value: "Uploading", desc };
}

function storyCard(story: ModelHomeReport["story"]) {
  if (!story) {
    const desc = "The first story's account isn't on this network.";
    return { value: "Not found here", desc };
  }
  const state = story.done ? "finished" : "writing";
  const desc = "Written here and checked word for word against a run off chain.";
  return { value: `${plural(story.written, "word piece")} · ${state}`, desc };
}

export function ModelCards({ report }: { readonly report: ModelHomeReport }) {
  return (
    <div className="ex-cards ex-cards--3">
      <Card address={LLM_DEVNET_MODEL} name="The model" {...modelCard(report.model)} />
      <Card
        address={LLM_DEVNET}
        name="The program"
        value="neuron_llm"
        desc="The code that runs the model, one Step at a time."
      />
      <Card address={LLM_DEVNET_STORY} name="The first story" {...storyCard(report.story)} />
    </div>
  );
}
