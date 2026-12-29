import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { FAILURE, KEYS } from "./sections.ts";

const FAILURE_HEAD = tableRow("Situation", "Behaviour");
const FAILURE_ROWS = [
  tableRow(
    "Solana unreachable while paying",
    "The paid tool doesn't run; the assistant is told nothing was charged",
  ),
  tableRow(
    "Payment sent, confirmation unclear",
    'Not treated as failed: "don\'t retry"; if it lands it becomes a credit for the retry',
  ),
  tableRow(
    "Process dies mid-payment",
    "The payment was journaled before sending and is reconciled at the next start",
  ),
  tableRow(
    "Allowance unreadable for 5 minutes",
    "Every tool is blocked, since Pause can't be confirmed",
  ),
  tableRow(
    "Receipts can't be posted",
    "Retried with backoff; never re-posted once landed; saved to disk rather than dropped",
  ),
  tableRow(
    "A block-production crash on Neuron Network",
    "The node exits, and health reports unhealthy, rather than running broken",
  ),
];

function FailureSection() {
  return (
    <>
      <Heading section={FAILURE} />
      <DocsTable head={FAILURE_HEAD} rows={FAILURE_ROWS} />
    </>
  );
}

function KeysSection() {
  return (
    <>
      <Heading section={KEYS} />
      <ul>
        <li>
          Session keys hold no SOL and can only act through the programs&apos; rules. A leaked
          session key can spend at most the remaining period allowance, and the owner can rotate it
          at once.
        </li>
        <li>
          RPC API keys belong in environment variables (<code>{"${HELIUS_API_KEY}"}</code>), not
          config files. The plugin and the node scrub credentials from logs and from anything shown
          to the assistant.
        </li>
        <li>
          By default a Neuron Network node only accepts connections from the computer it runs on (it
          listens on localhost), refuses browser requests from other sites (no CORS), and can
          require an access token (a bearer token).
        </li>
        <li>
          Prompts and outputs never leave the machine. Receipts hold only salted commitments. The
          private batch records hold the salts and must not be published.
        </li>
      </ul>
    </>
  );
}

export function Failure() {
  return (
    <>
      <FailureSection />
      <KeysSection />
    </>
  );
}
