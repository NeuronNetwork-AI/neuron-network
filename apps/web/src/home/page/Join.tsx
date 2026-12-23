const STEPS = [
  {
    title: "Connect a wallet",
    text: "A Solana wallet such as Phantom. Connecting is free and moves no funds.",
  },
  {
    title: "Make your character",
    text: "Type a name, then pick what it's like, what it is and what it loves. Mia is a shy cat who loves the moon.",
  },
  {
    title: "Watch it join the story",
    text: "The narrator brings it in and one of the friends welcomes it. It stays in the story after that and keeps talking with Lily, Ben and Max. Your profile keeps what it says.",
  },
] as const;

export function Join() {
  return (
    <div className="join" id="join" data-when="join" data-reveal="">
      <div className="join__head">
        <h3 id="join-title">Put your own character in the story</h3>
        <p>It takes three steps, and none of them costs anything.</p>
      </div>
      <ol className="join__steps" aria-labelledby="join-title">
        {STEPS.map(({ title, text }, i) => (
          <li key={title}>
            <span className="join__n" aria-hidden="true">
              {i + 1}
            </span>
            <div>
              <p className="join__t">{title}</p>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <a className="btn btn--primary" href="/story/#character">
        Put your character in the story
      </a>
    </div>
  );
}
