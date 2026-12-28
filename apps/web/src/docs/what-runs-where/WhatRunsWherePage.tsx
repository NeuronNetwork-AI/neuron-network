import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Heading } from "../frame/Heading.tsx";
import { ModelArticle } from "./ModelArticle.tsx";
import { MODEL_ROWS } from "./modelRows.ts";
import { OfficialLinks } from "./OfficialLinks.tsx";
import { WHAT_RUNS_WHERE_SECTIONS, WHERE } from "./sections.ts";
import "./page.css";
import "./rows.css";
import "./addresses.css";

export function WhatRunsWherePage() {
  return (
    <DocsFrame path="/docs/what-runs-where/" sections={WHAT_RUNS_WHERE_SECTIONS} look="ab">
      <header className="ab__head">
        <p className="hud">About</p>
        <h1>What runs where, and what&apos;s ours</h1>
        <p className="lead">
          Neuron Network is a decentralized network for verifiable, private AI on Solana. A small
          language model runs entirely on Solana, and bigger models run on Neuron Network, a chain
          of its own.
        </p>
      </header>
      <section className="ab__sec" aria-labelledby={WHERE.id}>
        <Heading section={WHERE} />
        {MODEL_ROWS.map((row) => (
          <ModelArticle key={row.title} {...row} />
        ))}
      </section>
      <OfficialLinks />
    </DocsFrame>
  );
}
