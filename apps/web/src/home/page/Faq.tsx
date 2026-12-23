import { memo } from "react";
import { FIRST_ENTRIES } from "./firstEntries.tsx";
import { LATER_ENTRIES } from "./faqEntries.tsx";

export const Faq = memo(function Faq() {
  return (
    <section className="sec" id="faq" aria-labelledby="faq-title">
      <div className="wrap faq">
        <h2 id="faq-title" data-reveal="">
          Questions
        </h2>
        <div className="faq__list" data-reveal="">
          {[...FIRST_ENTRIES, ...LATER_ENTRIES].map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              {answer}
            </details>
          ))}
        </div>
      </div>
    </section>
  );
});
