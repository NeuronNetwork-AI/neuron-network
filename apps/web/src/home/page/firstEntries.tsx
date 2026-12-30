import { REPOSITORY } from "../../chrome/links.ts";

export const FIRST_ENTRIES = [
  {
    question: "What is Solana?",
    answer: (
      <p>
        Solana is a public blockchain, which is a shared computer run by independent machines around
        the world. Anyone can see what runs on it and check the results, and no one can change them
        in secret.
      </p>
    ),
  },
  {
    question: "Is Neuron Network live?",
    answer: (
      <p>
        Yes. Neuron Network is live on testnet, where a language model writes the live story around
        the clock. A model more than 1,000 times smaller has been live on Solana&apos;s main network
        since December 15, 2026. It has written its first story there, and the same model on an
        ordinary computer wrote the same story, word for word. Private questions are not live yet,
        so anyone can read what you ask on the testnet.
      </p>
    ),
  },
  {
    question: "How is this different from other AI on Solana?",
    answer: (
      <p>
        Most AI on Solana runs the model on a server and uses Solana for payments. Some projects
        store the model&apos;s file on Solana and run the model somewhere else, on a server or in
        your browser. In both cases, a server&apos;s signature on an answer shows only which server
        sent it. On Neuron Network the answer itself can be checked. Our small model is stored on
        Solana and its math also runs there, one transaction at a time. The story it writes is saved
        on Solana next to the model, so you can check the answer as well as the payment.
      </p>
    ),
  },
  {
    question: "How can anyone check an answer?",
    answer: (
      <p>
        Most AI services can give two different answers to the same question, and they run on
        someone else&apos;s computer, so you can&apos;t confirm which model wrote either one. Our
        model on Solana uses only whole numbers, so it writes the same story on any computer when it
        starts from the same settings. The model and every step of its work are public on Solana. To
        check a story, you run the same model yourself. If your story matches the one on Solana,
        that model wrote it and nobody changed it.
      </p>
    ),
  },
  {
    question: "Is the code open source?",
    answer: (
      <p>
        Yes. The chain, the language model&apos;s program, the Solana programs and this site are on{" "}
        <a href={REPOSITORY}>GitHub</a>, under the Apache License 2.0. You can read the code, run
        your own copy and send changes.
      </p>
    ),
  },
  {
    question: "What is Neuron Network?",
    answer: (
      <>
        <p>
          Neuron Network is a decentralized network for verifiable, private AI on Solana, built as a
          chain of its own. Programs written for Solana run on it without changes. The heavy math a
          language model needs runs directly on the hardware, so it can run much bigger models than
          Solana can. Every minute or two it sends Solana&apos;s test network a short fingerprint of
          its whole ledger, and Solana keeps it. Anyone can run a node that runs every block again
          and signs a report of what it got, and anyone with a graphics card can write answers for
          it.
        </p>
        <p>
          <a href="/docs/rollup.html">How Neuron Network works, in the docs</a>
        </p>
      </>
    ),
  },
];
