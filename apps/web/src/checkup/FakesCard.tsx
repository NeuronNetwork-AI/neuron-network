import { useState } from "react";
import { fakeCardWords, strangersSent, unlistedWords } from "./fakeCardWords.ts";
import { FakeGroup } from "./FakeGroup.tsx";
import { groupedBy } from "./groups.ts";
import type { WalletReport } from "./report.ts";
import { plural } from "./words.ts";

const GROUPS_SHOWN = 5;

function FakeList({ report }: { readonly report: WalletReport }) {
  const [showsAll, setShowsAll] = useState(false);
  const groups = groupedBy(report.fakes, (fake) => fake.imitates);
  const hidden = groups.slice(GROUPS_SHOWN).flat().length;
  return (
    <div className="cu__groups">
      {groups.map((group, index) => (
        <FakeGroup
          key={group[0].imitates}
          fakes={group}
          tokens={report.tokens}
          isHidden={!showsAll && index >= GROUPS_SHOWN}
        />
      ))}
      {hidden > 0 && !showsAll && (
        <button
          type="button"
          className="btn btn--secondary btn--small cu__all"
          onClick={() => setShowsAll(true)}
        >
          {`Show ${plural(hidden, "more fake", "more fakes")}`}
        </button>
      )}
    </div>
  );
}

export function FakesCard({ report }: { readonly report: WalletReport }) {
  const { title, why } = fakeCardWords(report);
  const unlisted = unlistedWords(report);
  return (
    <section className="card cu__card">
      <h2 className="cu__h">{title}</h2>
      <p>{why}</p>
      <FakeList report={report} />
      {unlisted && <p className="cu__fine">{unlisted}</p>}
      {report.strangers > 0 && (
        <p className="cu__fine">
          {strangersSent(report.strangers, "other address", "other addresses")}
        </p>
      )}
    </section>
  );
}
