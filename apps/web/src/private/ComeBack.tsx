type ComeBackProps = {
  readonly onOpen: () => void;
  readonly onForget: () => void;
};

export function ComeBack({ onOpen, onForget }: ComeBackProps) {
  return (
    <section className="talk__left" aria-label="A question you left">
      <p>
        You left a question here before its answer was in. Anything said before that question
        isn&apos;t shown again, but the model still goes by it.
      </p>
      <p className="talk__choices">
        <button type="button" className="btn btn--small" onClick={onOpen}>
          Get the answer
        </button>
        <button type="button" className="again" onClick={onForget}>
          Forget it
        </button>
      </p>
    </section>
  );
}
