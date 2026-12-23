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
    question: "Is it live?",
    answer: (
      <p>
        Yes. Neuron Network is live as a test network, and a language model writes the live story
        there day and night. A model more than 1,000 times smaller has been on Solana's main network
        since December 15, 2026. It is stored there and has written its first story. The same model
        on an ordinary computer wrote the same story, word for word.
      </p>
    ),
  },
  {
    question: "How is this different from other AI on Solana?",
    answer: (
      <p>
        Most AI projects on Solana run the model on a server and use Solana for payments. A few also
        store the model's file on Solana, but the model still runs somewhere else, on their server
        or in your browser. When a server signs an answer, that shows which server sent it, not
        which model wrote it. Our small model is stored on Solana and its math runs there too, one
        transaction at a time. The story it writes is saved on Solana next to the model, so you can
        check the answer as well as the payment.
      </p>
    ),
  },
  {
    question: "How can anyone check it?",
    answer: (
      <p>
        Ask most AI the same question twice and you get two different answers. It also runs on
        someone else's computer, so you can't confirm which model wrote them. The math in our model
        on Solana uses only whole numbers, so the same model always writes the same story, on any
        computer. The model and every step of its work are public on Solana. Run the same model
        again, and if your story matches the one written on Solana, you know that model wrote it and
        nobody changed it.
      </p>
    ),
  },
  {
    question: "What is Neuron Network?",
    answer: (
      <>
        <p>
          It's our chain built for AI. Programs written for Solana run on it without changes. The
          heavy math a language model needs runs directly on the hardware, which is how it can run a
          much bigger model. Every minute or two it sends Solana's test network a short fingerprint
          of its whole ledger, and Solana keeps it. Anyone can run a node that runs every block
          again and signs a report of what it got.
        </p>
        <p>
          <a href="/docs/rollup.html">How Neuron Network works, in the docs</a>
        </p>
      </>
    ),
  },
];
