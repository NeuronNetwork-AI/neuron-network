import type { ReactNode } from "react";
import { ContractAddress } from "../../chrome/ContractAddress.tsx";
import { OFFICIAL_LINKS } from "../../chrome/links.ts";

type Entry = { readonly question: string; readonly answer: ReactNode };

const TOKEN_ANSWER = (
  <>
    <p>Yes. NEURON is our only token. It is on Solana, at the address below.</p>
    <ContractAddress />
    <p>
      Other coins use the name Neuron Network or the ticker NEURON, and they have nothing to do with
      us. Before you buy or send anything, check that the whole address matches.
    </p>
    <p>
      <a href={OFFICIAL_LINKS}>Our official links and addresses</a>
    </p>
  </>
);

export const LATER_ENTRIES: readonly Entry[] = [
  {
    question: "Why is the model on Solana so small?",
    answer: (
      <p>
        Every word takes a lot of math, and a Solana transaction can only do a fixed amount of it.
        The model on Solana&apos;s main network was kept to about 260,000 parameters so that it
        fits, and each word still takes a few transactions. On Neuron Network that math runs
        directly on the hardware, so the characters in the live story use a model with 362 million
        parameters, which can follow instructions. Every new model is measured the same way before
        it goes live, so you can compare them.
      </p>
    ),
  },
  {
    question: "What does it cost to run the model on Solana?",
    answer: (
      <p>
        A story costs a fraction of a cent per word, because Solana charges a small fixed fee for
        every transaction. Storing the model took a one-time deposit, which can&apos;t be taken back
        because the model is locked. Each story also needs a smaller deposit, which is returned when
        the story is closed.
      </p>
    ),
  },
  { question: "Is there a token?", answer: TOKEN_ANSWER },
  {
    question: "Is it safe from quantum computers?",
    answer: (
      <>
        <p>
          Neuron Network takes the same path to quantum safety as Solana. Today both use the same
          kind of signature, and a powerful enough quantum computer could forge one. Solana&apos;s
          developers said on December 3, 2026 that nobody needs to do anything today, and that
          backup keys are due on Solana&apos;s main network by March 31, 2027. Neuron Network runs
          on Solana&apos;s engine and takes the same upgrade. The fingerprints that let anyone check
          the model&apos;s work use different math, which the known quantum attacks don&apos;t
          break.
        </p>
        <p>
          <a href="/docs/security.html#quantum">Quantum computers, in the docs</a>
        </p>
      </>
    ),
  },
];
