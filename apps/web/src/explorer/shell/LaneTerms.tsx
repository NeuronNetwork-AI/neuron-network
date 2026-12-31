import { Term } from "./Terms.tsx";

const WORDS = [
  [
    "Question",
    "The transaction that starts a turn. It adds the turn's words to the story's conversation and asks the model to answer, all in one.",
  ],
  [
    "Answer",
    "What the model writes back. The chain runs the model and writes the answer into a later block, with no transaction of its own, and every node that runs the block again writes the same words.",
  ],
  [
    "Conversation",
    "An account that holds what the model reads: the setup, each question and each answer. The story has one.",
  ],
  [
    "Model lane",
    "Neuron Network's built-in way of running a model: a line takes one transaction instead of hundreds of Steps.",
  ],
] as const;

export function LaneTerms({ isHidden }: { readonly isHidden: boolean }) {
  return WORDS.map(([name, words]) => (
    <Term key={name} name={name} isHidden={isHidden}>
      {words}
    </Term>
  ));
}
