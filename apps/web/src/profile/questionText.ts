import type { Question } from "./profile.ts";

const QUESTIONS_SHOWN = 5;

export type ShownQuestion = {
  readonly lead: string;
  readonly quoted: string;
  readonly answer: string | null;
};

function capitalised(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function shownQuestion({ to, text, answer }: Question): ShownQuestion {
  const isToNarrator = to === "narrator";
  const who = isToNarrator ? "the narrator" : capitalised(to);
  const verb = isToNarrator ? "wrote" : "said";
  return {
    lead: isToNarrator ? "Told the narrator " : `Asked ${who} `,
    quoted: `“${text}”`,
    answer: answer && `${capitalised(who)} ${verb}, “${answer}”`,
  };
}

export function latestQuestions(questions: readonly Question[]): readonly ShownQuestion[] {
  return questions.slice(-QUESTIONS_SHOWN).toReversed().map(shownQuestion);
}
