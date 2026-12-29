import { memo } from "react";
import { FIRST_ENTRIES } from "./firstEntries.tsx";
import { LATER_ENTRIES } from "./faqEntries.tsx";

const ENTRIES = [...FIRST_ENTRIES, ...LATER_ENTRIES];

export const Faq = memo(function Faq() {
  return (
    <section className="sec" id="faq" aria-labelledby="faq-title">
      <div className="wrap">
        <h2 className="faq__title" id="faq-title">
          Questions
        </h2>
        <div className="faq">
          {ENTRIES.map(({ question, answer }, index) => (
            <details key={question} name="questions" open={index === 0}>
              <summary>{question}</summary>
              <div className="faq__answer">{answer}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
});
