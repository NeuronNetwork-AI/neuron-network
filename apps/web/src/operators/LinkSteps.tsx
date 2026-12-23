const STEPS = [
  "Connect your wallet with the button at the top of the page.",
  "Enter the machine's address and approve the message. It says this wallet owns that machine, for this chain, now.",
  "Run the command the page shows on the machine, within five minutes. A link signed by only one side is refused.",
];

export function LinkSteps() {
  return (
    <ol className="steps">
      {STEPS.map((step, index) => (
        <li key={step}>
          <span>{`0${index + 1}`}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
