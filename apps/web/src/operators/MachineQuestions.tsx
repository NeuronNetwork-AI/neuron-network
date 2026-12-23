function WhatAWriterSees() {
  return (
    <details>
      <summary>What does a machine that writes answers see and do?</summary>
      <div className="faq__a">
        <p>
          Only questions that are already public on the chain. It asks for work by itself, so it
          needs no open port.
        </p>
        <p>
          It gets readers&apos; chat questions for the models it runs, and other machines&apos;
          answers to read again. It doesn&apos;t write the live story.
        </p>
        <p>
          Every answer it writes is read again on another machine before a block holds it. A wrong
          answer is never recorded, whatever the machine or its card check says.
        </p>
      </div>
    </details>
  );
}

function ModelAndCard() {
  return (
    <details>
      <summary>Which model, and what card does it need?</summary>
      <div className="faq__a">
        <p>
          A card with 8 GB of memory should run the larger model, Qwen3-4B, a 4 GB download. We are
          still measuring it across more cards.
        </p>
        <p>
          On Windows, start with the small test model for now. Qwen3-4B stopped mid-answer on the
          one Windows PC tried, likely because Windows resets a card that stays busy for more than 2
          seconds.
        </p>
      </div>
    </details>
  );
}

function PayAndKey() {
  return (
    <details>
      <summary>Is anything paid, and what does the key hold?</summary>
      <div className="faq__a">
        <p>Not yet.</p>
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
      <PayAndKey />
    </>
  );
}
