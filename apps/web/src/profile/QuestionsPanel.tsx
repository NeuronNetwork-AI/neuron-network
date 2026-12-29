import type { ShownQuestion } from "./questionText.ts";

export function QuestionsPanel({ questions }: { readonly questions: readonly ShownQuestion[] }) {
  return (
    <section className="card panel" aria-labelledby="q-h" hidden={questions.length === 0}>
      <h2 className="caption" id="q-h">
        Questions for the cast
      </h2>
      <ol className="qs">
        {questions.map(({ lead, quoted, answer }, index) => (
          <li key={index} className="q">
            <p className="q__asked">
              <span>{lead}</span>
              {quoted}
            </p>
            {answer && <p className="q__answer">{answer}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
