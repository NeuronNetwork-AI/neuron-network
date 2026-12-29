import { useState } from "react";
import type { ToggleEvent } from "react";
import { useServices } from "../page/services.ts";
import { cardNames, driverText, loadCheckedCards, modelName, verdictText } from "./checkedCards.ts";
import type { CheckedCards as Checked } from "./checkedCards.ts";

const NOTES = {
  loading: "Loading the list…",
  closed: "Machines can't write answers here yet, so no card is listed.",
  unreachable: "The list didn't load. Close this question and open it again to retry.",
};
const NONE_YET = "No machine has reported its card yet.";

function noteFor(checked: Checked): string | null {
  if (checked.kind !== "listed") return NOTES[checked.kind];
  return checked.cards.length === 0 ? NONE_YET : null;
}

function CardTable({ cards, models }: Extract<Checked, { kind: "listed" }>) {
  return (
    <div className="rows" hidden={cards.length === 0}>
      <table className="rows__t">
        <thead>
          <tr>
            <th scope="col">Card</th>
            <th scope="col">System and driver</th>
            <th scope="col">Model</th>
            <th scope="col">Check</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((card) => (
            <tr key={JSON.stringify([card.system, card.cards, card.model])}>
              <td data-label="Card">{cardNames(card)}</td>
              <td data-label="System and driver">{driverText(card)}</td>
              <td data-label="Model">{modelName(card, models)}</td>
              <td data-label="Check">{verdictText(card)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CheckedCards() {
  const { server } = useServices();
  const [checked, setChecked] = useState<Checked>({ kind: "loading" });
  const note = noteFor(checked);
  const load = ({ currentTarget }: ToggleEvent<HTMLDetailsElement>) => {
    if (currentTarget.open) void loadCheckedCards(server).then(setChecked);
  };
  return (
    <details onToggle={load}>
      <summary>Which cards have passed the check?</summary>
      <div className="faq__a">
        <p>
          Every machine checks its cards at each start and says how they did. A kind of card that
          gives wrong results on machines of two owners or more isn&apos;t used until a newer driver
          passes.
        </p>
        <p role="status" hidden={note === null}>
          {note}
        </p>
        {checked.kind === "listed" && <CardTable {...checked} />}
      </div>
    </details>
  );
}
