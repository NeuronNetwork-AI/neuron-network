const STEPS = [
  "Connect your wallet with the button at the top of the page.",
  "Enter the machine's address and approve the message in your wallet. The message states that this wallet owns that machine on this chain.",
  "On the machine, run the command this page shows within five minutes. The machine signs too, because a link needs both signatures.",
];

export function LinkSteps() {
  return (
    <ol className="steps">
      {STEPS.map((step, index) => (
        <li key={step}>
          <span>{index + 1}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
