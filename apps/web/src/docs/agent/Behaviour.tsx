import { Heading } from "../frame/Heading.tsx";
import { MESSAGES, BEHAVIOUR } from "./sections.ts";

function MessagesSection() {
  return (
    <>
      <Heading section={MESSAGES} />
      <p>
        Neuron Agent returns the reason to the model as &quot;Tool call … was blocked by a plugin:
        …&quot;:
      </p>
      <ul>
        <li>
          <code>This assistant is paused by its owner.</code>
        </li>
        <li>
          <code>
            &quot;book_flight&quot; costs $274.00, which is above the ask-first limit of $10.00. Ask
            the owner to approve it.
          </code>
        </li>
        <li>
          <code>
            &quot;deep_research&quot; costs $9.00, but only $2.00 of this week&apos;s allowance is
            left.
          </code>
        </li>
        <li>
          <code>
            The payment for &quot;web_search&quot; ($0.02) is still being confirmed. Don&apos;t
            retry yet: …
          </code>
        </li>
        <li>
          <code>
            Couldn&apos;t reach Solana to pay for &quot;web_search&quot;. Nothing was charged; try
            again shortly.
          </code>
        </li>
      </ul>
    </>
  );
}

function BehaviourSection() {
  return (
    <>
      <Heading section={BEHAVIOUR} />
      <ul>
        <li>
          <strong>Fails closed for money.</strong> If anything goes wrong while paying, the paid
          tool doesn&apos;t run. Each payment is journaled to disk before it&apos;s sent, and
          reconciled at the next start if the process dies.
        </li>
        <li>
          <strong>An unclear outcome isn&apos;t a failure.</strong> If a payment was sent but its
          confirmation timed out, the assistant is told not to retry. If it lands, its receipt is
          recorded and it becomes a credit the next identical call uses, so nobody is charged twice.
        </li>
        <li>
          <strong>Blocked after payment.</strong> If the tool then needs owner approval in Neuron
          Agent (<code>BLOCKED: …</code>), the payment becomes a credit for the retry. Other tool
          failures keep the payment, like a paid API call that errors.
        </li>
        <li>
          <strong>Pause fails closed.</strong> If the allowance can&apos;t be read for{" "}
          <code>maxStalenessMs</code>, or ever, every tool is blocked.
        </li>
        <li>
          <strong>A wrong setup refuses to start.</strong> A missing receipt log, or a log or
          allowance that belongs to a different key, stops the assistant from loading.
        </li>
      </ul>
    </>
  );
}

export function Behaviour() {
  return (
    <>
      <MessagesSection />
      <BehaviourSection />
    </>
  );
}
