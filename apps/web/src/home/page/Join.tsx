const STEPS = [
  {
    title: "Connect a wallet",
    text: "Any Solana wallet works, such as Phantom. Connecting it is free and moves no funds.",
  },
  {
    title: "Make your character",
    text: "Choose a name, a personality, a kind of character and something it loves. For example, Mia is a shy cat who loves the moon.",
  },
  {
    title: "Watch it join the story",
    text: "The narrator introduces your character and one of the others welcomes it. It then keeps taking turns with Lily, Ben and Max, and your profile keeps a record of what it says.",
  },
] as const;

export function Join() {
  return (
    <section className="sec" id="join" data-when="join" aria-labelledby="join-title">
      <div className="wrap split">
        <header className="split__head">
          <h2 id="join-title">Add your own character to the story</h2>
          <p className="sec__lede">
            Readers can add a character of their own to the live story, and it costs nothing.
          </p>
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
