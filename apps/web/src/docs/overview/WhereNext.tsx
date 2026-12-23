import { Heading } from "../frame/Heading.tsx";
import { START } from "./sections.ts";

const NEXT_PAGES = [
  {
    href: "/docs/quickstart.html",
    title: "Quickstart",
    line: "Build everything, run the tests, and run your own copy of Neuron Network.",
  },
  {
    href: "/docs/concepts.html",
    title: "Allowances and receipts",
    line: "How allowances, ask-first requests, receipts and settlement work.",
  },
  {
    href: "/docs/agent.html",
    title: "Agent plugin",
    line: "Give a Neuron Agent assistant an allowance and receipts with one config file.",
  },
  {
    href: "/docs/sdk.html",
    title: "TypeScript SDK",
    line: "Build receipts, verify proofs and read events from your own code.",
  },
  {
    href: "/docs/programs.html",
    title: "Programs reference",
    line: "Every instruction, account and error, generated from the IDLs.",
  },
  {
    href: "/docs/security.html",
    title: "Security & trust model",
    line: "What the system enforces and proves today, and what it doesn't yet.",
  },
];

export function WhereNext() {
  return (
    <>
      <Heading section={START} />
      <div className="cards cards--docs cards--3">
        {NEXT_PAGES.map(({ href, title, line }) => (
          <a key={href} className="card" href={href}>
            <h3>{title}</h3>
            <p>{line}</p>
          </a>
        ))}
      </div>
    </>
  );
}
