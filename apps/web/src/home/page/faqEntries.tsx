import type { ReactNode } from "react";
import { CONTRACT_ADDRESS } from "../../chrome/contractAddress.ts";
import { CopyButton } from "../../chrome/CopyButton.tsx";
import { OFFICIAL_LINKS } from "../../chrome/links.ts";

type Entry = { readonly question: string; readonly answer: ReactNode };

const TOKEN_ANSWER = (
  <>
    <p>Yes. NEURON is our token on Solana, and this is the only contract address that's ours.</p>
    <p className="faq__ca">
      <code>{CONTRACT_ADDRESS}</code> <CopyButton text={CONTRACT_ADDRESS} />
    </p>
    <p>
      Other coins use the name Neuron Network or the ticker NEURON. They aren't ours, so check the
      whole address, not just the name.
    </p>
    <p>
      <a href={OFFICIAL_LINKS}>Our official links and addresses</a>
    </p>
  </>
);

export const LATER_ENTRIES: readonly Entry[] = [
  {
    question: "Why is the model so small?",
    answer: (
      <p>
        Every word takes a lot of math, and a Solana transaction can only do so much. The model on
        Solana is small, about 260,000 parameters, so each word takes only a few transactions. On
        Neuron Network, where that math runs directly on the hardware, the live characters already
        use one with 362 million parameters. It can follow instructions, so each turn the story asks
        a character what they say next. Every new model is measured the same way before it goes
        live, so you can see whether it's better.
      </p>
    ),
  },
  {
    question: "Does it cost money to run?",
    answer: (
      <p>
        A little. Solana charges a tiny fixed fee for every transaction, so a story costs a fraction
        of a cent per word. Storing the model takes a one-time deposit, which stays with it for good
        because the model is locked. Each story takes a smaller deposit, which comes back when the
        story is closed.
      </p>
    ),
  },
  { question: "Is there a token?", answer: TOKEN_ANSWER },
  {
    question: "Is it safe from quantum computers?",
    answer: (
      <>
        <p>
          Not yet, and neither is Solana. Both use the same kind of signature, and a powerful enough
          quantum computer could forge one. Solana's developers said on December 3, 2026 that nobody
          needs to do anything today, and that backup keys are due on Solana's main network by March
          31, 2027. Neuron Network runs on Solana's engine, so it will take the same upgrade. The
          fingerprints that let anyone check the model's work use different math, which the known
          quantum attacks don't break.
        </p>
        <p>
          <a href="/docs/security.html#quantum">Quantum computers, in the docs</a>
        </p>
      </>
    ),
  },
];
