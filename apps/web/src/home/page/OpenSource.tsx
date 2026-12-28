import { GitHubMark } from "../../chrome/GitHubMark.tsx";
import { CONTRIBUTING, REPOSITORY } from "../../chrome/links.ts";

const WAYS = [
  {
    title: "Read the code",
    text: "The repository holds the chain, the language model's program, the Solana programs and this site.",
    href: REPOSITORY,
  },
  {
    title: "Run it yourself",
    text: "The quickstart shows how to build it, run its tests and start your own copy of Neuron Network.",
    href: "/docs/quickstart.html",
  },
  {
    title: "Contribute",
    text: "The contributing guide explains how to report a bug, suggest an idea or send a change.",
    href: CONTRIBUTING,
  },
] as const;

export function OpenSource() {
  return (
    <section className="sec" id="code" aria-labelledby="code-title">
      <div className="wrap split">
        <header className="split__head">
          <h2 id="code-title">The code is open source</h2>
          <p className="sec__lede">
            Neuron Network's code is public on GitHub under the Apache License 2.0, so anyone can
            read it, run it and build on it.
          </p>
          <a className="btn btn--primary" href={REPOSITORY} rel="noopener">
            <GitHubMark />
            Star it on GitHub
          </a>
        </header>
        <ul className="ways">
          {WAYS.map(({ title, text, href }) => (
            <li key={title}>
              <a href={href}>
                <strong>{title}</strong>
                <span>{text}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
