import { ComeBack } from "./ComeBack.tsx";
import type { Exchange } from "./exchange.ts";
import { answeredIn, progressText } from "./exchange.ts";
import { KeepTalk } from "./KeepTalk.tsx";
import { OpenKept } from "./OpenKept.tsx";
import { QuestionBox } from "./QuestionBox.tsx";
import { SaveAnswer } from "./SaveAnswer.tsx";
import type { OpenTalk } from "./talk.ts";
import type { Trial } from "./trial.ts";
import { useLeftQuestion } from "./useLeftQuestion.ts";
import { useTalk } from "./useTalk.ts";
import type { LeftQuestion, Waiting } from "./waiting/waiting.ts";

function ExchangeLines({ exchange }: { readonly exchange: Exchange }) {
  const { question, answer, progress } = exchange;
  return (
    <li className="talk__one">
      <p className="talk__you">{question}</p>
      {answer && <p className="talk__model">{answer}</p>}
      <p className={`talk__state is-${progress.kind}`}>{progressText(exchange)}</p>
      {"answered" in progress && <SaveAnswer answered={progress.answered} />}
    </li>
  );
}

type PrivateTalkProps = {
  readonly trial: Trial;
  readonly openTalk: OpenTalk;
  readonly waiting: Waiting;
};

export function PrivateTalk({ trial, openTalk, waiting }: PrivateTalkProps) {
  const talk = useTalk(trial, openTalk, waiting);
  const { exchanges, isAsking, canLeave, ask, stop, startAgain, goOnFrom } = talk;
  const { left, take } = useLeftQuestion(waiting);
  const withLeft = (use: (question: LeftQuestion) => Promise<void>) => () => {
    const question = take();
    if (question) void use(question);
  };
  const answers = answeredIn(exchanges);
  return (
    <>
      <p className="talk__warning">
        This is a trial. Its machines aren&apos;t sealed, so whoever runs them could read what you
        write, and the site sees where it comes from. Don&apos;t type anything private.
      </p>
      <ol className="talk" aria-label="Your conversation" aria-live="polite" aria-busy={isAsking}>
        {exchanges.map((exchange) => (
          <ExchangeLines key={exchange.id} exchange={exchange} />
        ))}
      </ol>
      {left && exchanges.length === 0 && (
        <ComeBack onOpen={withLeft(talk.comeBack)} onForget={withLeft(talk.forget)} />
      )}
      <QuestionBox isAsking={isAsking} onAsk={(text) => void ask(text)} onStop={stop} />
      {answers.length > 0 && !isAsking && <KeepTalk answers={answers} />}
      {exchanges.length === 0 && <OpenKept onOpen={goOnFrom} />}
      <p className="talk__fine">
        {"The conversation is only in this tab. Closing it forgets everything you didn't save. "}
        {canLeave &&
          "You can close it while you wait: this question is kept locked in this browser, and you can come back for its answer within a day. "}
        {exchanges.length > 0 && (
          <button type="button" className="again" onClick={startAgain}>
            Forget it now
          </button>
        )}
      </p>
    </>
  );
}
