import { CheckedCards } from "./CheckedCards.tsx";

function WhatAWriterSees() {
  return (
    <details>
      <summary>What does a machine that writes answers see and do?</summary>
      <div className="faq__a">
        <p>
          It only sees questions that are already public on the chain. The machine connects to the
          network to ask for work, so it needs no open port.
        </p>
        <p>
          Its work is to answer readers&apos; chat questions for the models it runs and to check
          other machines&apos; answers. It doesn&apos;t write the live story.
        </p>
        <p>
          Every answer it writes is checked on another machine before it goes into a block. A wrong
          answer is never recorded, whatever the machine or its card check says.
        </p>
      </div>
    </details>
  );
}

function ModelAndCard() {
  return (
    <details>
      <summary>Which model can my card run?</summary>
      <div className="faq__a">
        <p>
          A card with 8 GB of memory should run the larger model, Qwen3-4B, a 4 GB download. We keep
          measuring it across more cards.
        </p>
        <p>
          On Windows, start with the small test model. On the Windows PC tested, Qwen3-4B stopped
          mid-answer, likely because Windows resets a card that stays busy for more than 2 seconds.
        </p>
      </div>
    </details>
  );
}

function KeptOrRemoved() {
  return (
    <details>
      <summary>When is a machine paused or removed?</summary>
      <div className="faq__a">
        <p>
          <b>Paused.</b> Your wallet has to keep enough NEURON. If it stops, your machines are
          paused within about 30 seconds, and they start again automatically once it holds enough.
        </p>
        <p>
          <b>On trial.</b> A new machine starts with a quarter of a full share of requests, and gets
          a full share after 100 correct answers.
        </p>
        <p>
          <b>Removed.</b> A machine that gives three wrong answers is removed, and your other
          machines keep working. The team can also remove any machine, and one it has removed is not
          let back in automatically.
        </p>
      </div>
    </details>
  );
}

function NewerVersion() {
  return (
    <details>
      <summary>How do I know when to update a machine?</summary>
      <div className="faq__a">
        <p>
          Its log says so once a day while the network runs a newer version, and the list above
          marks it as older. Nothing is downloaded or installed without you.
        </p>
        <p>
          To update, stop the machine, get the newest release and start it again with the same
          folder. It keeps its key and its models. When a version is about to get no more work, the
          log also names the day.
        </p>
      </div>
    </details>
  );
}

function PayAndKey() {
  return (
    <details>
      <summary>Are operators paid, and what does the key hold?</summary>
      <div className="faq__a">
        <p>
          Nothing is paid on the testnet. Paid operation is planned for the main network, and
          payment for questions is planned too.
        </p>
        <p>
          Each machine makes its own key the first time it starts. The key only signs that
          machine&apos;s work, and it holds no funds.
        </p>
      </div>
    </details>
  );
}

export function MachineQuestions() {
  return (
    <>
      <WhatAWriterSees />
      <ModelAndCard />
      <CheckedCards />
      <KeptOrRemoved />
      <NewerVersion />
      <PayAndKey />
    </>
  );
}
