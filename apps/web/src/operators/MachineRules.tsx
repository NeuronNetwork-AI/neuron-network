export function MachineRules() {
  return (
    <ul className="rules">
      <li>
        <b>The gate</b>
        <span>
          Your wallet passes the gate while it holds enough NEURON. If it stops passing, your
          machines are paused within about 30 seconds, and they start again automatically once it
          passes.
        </span>
      </li>
      <li>
        <b>The trial</b>
        <span>
          A new machine starts with a quarter of a full share of requests, and gets a full share
          after 100 correct answers.
        </span>
      </li>
      <li>
        <b>Wrong answers</b>
        <span>
          A machine that gives three wrong answers is removed, and your other machines keep working.
        </span>
      </li>
      <li>
        <b>The team</b>
        <span>
          The team can remove any machine, and a machine it has removed is not let back in
          automatically.
        </span>
      </li>
    </ul>
  );
}
