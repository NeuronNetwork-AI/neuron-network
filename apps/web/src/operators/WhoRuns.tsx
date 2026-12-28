export function WhoRuns() {
  return (
    <header className="ops__sub">
      <h2 id="who-h">Who runs the network?</h2>
      <p className="lead">
        An operator runs Neuron Network&apos;s software on their own computer, which can do either
        of two jobs. A machine that writes answers runs the language model on its graphics card, and
        another machine checks every answer before it goes into a block. A node that checks the
        chain runs every block again and signs a report of its results.
      </p>
    </header>
  );
}
