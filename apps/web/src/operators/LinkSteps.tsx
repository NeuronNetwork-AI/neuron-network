const STEPS = [
  "Connect your wallet with the button at the top of the page.",
  "Enter the machine's address and approve the message in your wallet. It says that this wallet owns that machine. Signing is free and moves no funds.",
  "Within five minutes, run the command this page shows on the machine. It signs too, because a link needs both signatures.",
];

export function LinkSteps() {
  return (
    <ol className="steps">
      {STEPS.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}
