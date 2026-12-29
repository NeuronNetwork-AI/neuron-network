import { useSyncExternalStore } from "react";
import { counted } from "../words/counted.ts";
import { useServices } from "../page/services.ts";
import type { Opening } from "./answers.ts";
import { logAddressOn } from "./logAddress.ts";

const neverChanges = () => () => undefined;

function useLogAddress(): string {
  const { server } = useServices();
  return useSyncExternalStore(
    neverChanges,
    () => logAddressOn(server.address),
    () => logAddressOn(""),
  );
}

function Rubric() {
  return (
    <div>
      <h2>What makes a line good</h2>
      <dl className="rubric">
        <div>
          <dt>Good</dt>
          <dd>
            It answers what the model was asked, fits the story so far, and reads like something
            that character would say.
          </dd>
        </div>
        <div>
          <dt>Not good</dt>
          <dd>
            It makes no sense, repeats an earlier line, leaves the story, or speaks for the wrong
            character.
          </dd>
        </div>
        <div>
          <dt>Not sure</dt>
          <dd>
            Use this when you can&apos;t tell either way. A set of ten needs at least one line
            marked good or not good.
          </dd>
        </div>
      </dl>
    </div>
  );
}

function CountsLine({ opening }: { readonly opening: Opening }) {
  const counts = opening.kind === "open" ? opening.counts : null;
  return (
    <p className="fine" hidden={!counts}>
      {counts &&
        `Readers have sent ${counted(counts.sheets, "set")} of ten from ${counted(counts.wallets, "wallet")}.`}
    </p>
  );
}

export function AboutPicks({ opening }: { readonly opening: Opening }) {
  const logAddress = useLogAddress();
  return (
    <section className="about" aria-label="About picks">
      <Rubric />
      <div>
        <h2>What happens to your picks</h2>
        <ul className="facts">
          <li>
            Each set of ten goes into a public log with the wallet address that signed it. Anyone
            can read <a href={logAddress}>the log</a> and check every signature.
          </li>
          <li>
            The lines are chosen for you, and each one goes to up to three readers so that their
            picks can be compared.
          </li>
          <li>We want to train the next version of the model on the lines readers mark good.</li>
        </ul>
        <CountsLine opening={opening} />
      </div>
    </section>
  );
}
