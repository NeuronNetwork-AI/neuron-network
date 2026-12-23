import { Panel, Section } from "../parts/Section.tsx";
import { Stat } from "../parts/Stat.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { Sk, SkRows, Wait } from "../parts/waiting.tsx";
import { CARD_NAMES, DEVNET_LEAD, LATEST_HERE, NEWEST_BLOCKS, WHATS_HERE } from "./leads.ts";

const DEVNET_STATS = ["Latest block", "Network", "Program last active", "Model"];
const OTHER_STATS = ["Latest block", "Block height", "Transactions so far", "Network"];
const OTHER_HEADS = ["Block", "When", { text: "Transactions", cls: "num" } as const, "Block hash"];

function Cards() {
  return (
    <div className="ex-cards ex-cards--3">
      {CARD_NAMES.map((name) => (
        <div key={name} className="ex-card">
          <span className="ex-card__k">{name}</span>
          <strong>
            <Sk width="14ch" />
          </strong>
          <span className="ex-card__desc">
            <Sk width="94%" /> <Sk width="62%" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function HomeWaiting({ isDevnet }: { readonly isDevnet: boolean }) {
  const { from, firstSection } = useAround();
  const next = sectionIds(firstSection);
  const stats = isDevnet ? DEVNET_STATS : OTHER_STATS;
  return (
    <>
      <div className="ex-title">
        <h1>{isDevnet ? "The language model on Solana devnet" : from}</h1>
      </div>
      <p className="ex-lead">{isDevnet ? DEVNET_LEAD : "A Solana-compatible network."}</p>
      <Section id={next()} title="Status" desc={<Wait>{`Reading ${from}…`}</Wait>}>
        <dl className="stats-grid">
          {stats.map((name) => (
            <Stat key={name} name={name} hint={<Sk width="16ch" />}>
              <Sk width="5ch" />
            </Stat>
          ))}
        </dl>
      </Section>
      {isDevnet ? (
        <>
          <Section id={next()} title="What's here" desc={WHATS_HERE}>
            <Cards />
          </Section>
          <Section id={next()} title="Latest language model transactions" desc={LATEST_HERE}>
            <Panel>
              <SkRows heads={["When", "What it did", "Transaction"]} count={8} />
            </Panel>
          </Section>
        </>
      ) : (
        <Section id={next()} title="Latest blocks" desc={NEWEST_BLOCKS}>
          <Panel>
            <SkRows heads={OTHER_HEADS} count={8} />
          </Panel>
        </Section>
      )}
    </>
  );
}
