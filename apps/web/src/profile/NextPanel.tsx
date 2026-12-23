type NextPanelProps = {
  readonly hidden: boolean;
  readonly offersJoining: boolean;
};

export function NextPanel({ hidden, offersJoining }: NextPanelProps) {
  return (
    <section className="next" aria-label="What to do next" hidden={hidden}>
      <a className="btn btn--primary" href="/story/#character" hidden={!offersJoining}>
        Put your own character in the story
      </a>
      <a className="btn btn--secondary" href="/story/">
        Watch the story
      </a>
      <a className="btn btn--secondary" href="/picks/">
        Read ten lines and mark the good ones
      </a>
    </section>
  );
}
