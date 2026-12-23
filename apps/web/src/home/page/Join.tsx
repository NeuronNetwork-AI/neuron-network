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
    text: "The narrator brings it in and one of the friends welcomes it. It keeps talking with Lily, Ben and Max after that, and your profile keeps what it says.",
  },
] as const;

export function Join() {
  return (
    <section className="sec" id="join" data-when="join" aria-labelledby="join-title">
      <div className="wrap split">
        <header className="split__head">
          <h2 id="join-title">Put your own character in it</h2>
          <p className="sec__lede">It takes three steps, and none of them costs anything.</p>
          <a className="btn btn--primary" href="/story/#character">
            Make a character
          </a>
        </header>
        <ol className="join__steps" aria-labelledby="join-title">
          {STEPS.map(({ title, text }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
