import { MachineQuestions } from "./MachineQuestions.tsx";
import { ReportQuestions } from "./ReportQuestions.tsx";

export function Faq() {
  return (
    <section className="faq" aria-labelledby="faq-h">
      <h2 id="faq-h">Questions</h2>
      <ReportQuestions />
      <MachineQuestions />
    </section>
  );
}
