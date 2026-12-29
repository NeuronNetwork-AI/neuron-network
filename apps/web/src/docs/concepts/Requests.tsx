import { Heading } from "../frame/Heading.tsx";
import { REQUESTS } from "./sections.ts";

export function Requests() {
  return (
    <>
      <Heading section={REQUESTS} />
      <p>
        A payment outside the rules isn&apos;t refused outright. It becomes a{" "}
        <strong>spend request</strong> the owner reviews (&quot;Found a $274 flight. Book
        it?&quot;):
      </p>
      <ol>
        <li>
          The assistant calls <code>request_spend</code>. It records the destination, the wallet
          that owns it, the amount and a memo.
        </li>
        <li>
          The owner approves or cancels. On approval the program pays the exact destination
          requested, and only if it still belongs to the same wallet and the assistant&apos;s key
          hasn&apos;t been replaced since.
        </li>
        <li>
          Approved payments don&apos;t count against the weekly allowance, which only covers what
          the assistant may spend <em>without asking</em>.
        </li>
      </ol>
      <p>
        At most 16 requests can be open at once, so a looping assistant can&apos;t bury the owner in
        them.
      </p>
    </>
  );
}
