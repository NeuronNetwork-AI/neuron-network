export function MachineRules() {
  return (
    <ul className="rules">
      <li>
        <b>The gate</b>
        <span>
          When your wallet stops passing, your machines are paused within about 30 seconds, and
          carry on by themselves when it passes again.
        </span>
      </li>
      <li>
        <b>The trial</b>
        <span>
          A new machine gets a quarter of a full share of requests, and a full share after 100
          correct answers.
        </span>
      </li>
      <li>
        <b>Wrong answers</b>
        <span>Three wrong answers take out that machine. Your other machines carry on.</span>
      </li>
      <li>
        <b>The team</b>
        <span>
          Can still remove any machine. A machine it removed is not let back in by itself.
        </span>
      </li>
    </ul>
  );
}
