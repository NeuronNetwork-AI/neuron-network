import type { ReactNode } from "react";
import { CONTRACT_ADDRESS } from "../../chrome/contractAddress.ts";
import { CopyButton } from "../../chrome/CopyButton.tsx";
import { OFFICIAL_LINKS } from "../../chrome/links.ts";

type Entry = { readonly question: string; readonly answer: ReactNode };

const TOKEN_ANSWER = (
  <>
    <p>Yes. NEURON is our token on Solana, and this is its contract address. We have no other.</p>
    <p className="faq__ca">
      <code>{CONTRACT_ADDRESS}</code> <CopyButton text={CONTRACT_ADDRESS} />
    </p>
    <p>
      Other coins use the name Neuron Network or the ticker NEURON and have nothing to do with us.
      Check the whole address, never the name alone.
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
        Every word takes a lot of math, and a Solana transaction has a fixed compute budget. The
        model on Solana&apos;s main network runs entirely inside Solana&apos;s compute budget. It
        has about 260,000 parameters, and each word takes a few transactions. On Neuron Network,
        where that math runs directly on the hardware, the live characters already use one with 362
        million parameters. It can follow instructions, so each turn the story asks a character what
        they say next. Every new model is measured the same way before it goes live, so you can see
        whether it&apos;s better.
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
