import type { ReactNode } from "react";
import { Panel, Section } from "../parts/Section.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";

type LiveLayoutProps = {
  readonly lane: boolean;
  readonly shared: boolean;
  readonly pulse: ReactNode;
  readonly now: ReactNode;
  readonly cards: ReactNode;
  readonly story: ReactNode;
  readonly blocks: ReactNode;
  readonly made?: ((id: string) => ReactNode) | undefined;
};

const PLAIN_LEAD =
  "Neuron Network is our chain built for AI. Four characters are writing a story on it together, one line at a time, and every word is chosen on chain.";
const LANE_LEAD =
  "Neuron Network is our chain built for AI. Four characters are writing a story on it together, one line at a time. Each line is one question to the model, and the chain writes the answer into a block.";

function castWords(lane: boolean, shared: boolean): string {
  if (lane) {
    return "Lily, Ben, Max, the narrator and readers' characters share the story, and one conversation on the model lane holds all of it. Each turn, our server asks the model what a character says next.";
  }
  return shared
    ? "Lily, Ben, Max, the narrator and readers' characters share the story, and one session account holds all of it. Each turn, our server asks the model what a character says next."
    : "Four characters share the story. Each has a session account where its turns are written.";
}

function wordsFor(lane: boolean) {
  return {
    activity: lane
      ? "How busy the chain is. Each bar is one block, and taller bars hold more questions and answers."
      : "How busy the chain is. Each bar is one block, and taller bars hold more transactions.",
    now: lane
      ? "The newest line, read from the chain."
      : "The newest line, read from the chain. While a character is mid-line, it shows here as it's written.",
    story: lane
      ? "The story so far, newest first, with the question that started each line and the block its answer is in."
      : "The story so far, newest first, with the prompt that started each line and the blocks that wrote it.",
  };
}

export function LiveLayout({ lane, shared, made, ...part }: LiveLayoutProps) {
  const next = sectionIds(useAround().firstSection);
  const madeSection = made?.(next());
  const words = wordsFor(lane);
  return (
    <>
      <div className="ex-title">
        <h1>Neuron Network</h1>
      </div>
      <p className="ex-lead">{`${lane ? LANE_LEAD : PLAIN_LEAD} This page reads the chain and updates every few seconds.`}</p>
      <Section id={next()} title="Activity" desc={words.activity}>
        {part.pulse}
      </Section>
      <Section id={next()} title="Right now" desc={words.now}>
        {part.now}
      </Section>
      <Section id={next()} title="The cast" desc={castWords(lane, shared)}>
        <div className="ex-cards">{part.cards}</div>
      </Section>
      <Section id={next()} title="Latest lines" desc={words.story}>
        <Panel>{part.story}</Panel>
      </Section>
      <Section
        id={next()}
        title="Latest blocks"
        desc="The newest blocks and the line each one worked on."
      >
        <Panel>{part.blocks}</Panel>
      </Section>
      {madeSection}
    </>
  );
}
