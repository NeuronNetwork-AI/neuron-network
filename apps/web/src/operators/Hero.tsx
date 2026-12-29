import { DustCanvas } from "../dust/DustCanvas.tsx";
import { MODEL_AT_WORK } from "./operatorScene.ts";

export function Hero({ onJoin }: { readonly onJoin: () => void }) {
  return (
    <header className="ops__head">
      <div className="ops__copy">
        <h1>Help run the network</h1>
        <p className="lead">
          Lend your computer to the network. An AI coding agent does the setup for you, and you
          don&apos;t need an account.
        </p>
        <div className="ops__actions">
          <button type="button" className="btn btn--primary" onClick={onJoin}>
            Join the network
          </button>
          <a className="btn btn--secondary" href="#manual">
            Set it up yourself
          </a>
        </div>
      </div>
      <DustCanvas className="ops__dust" first={MODEL_AT_WORK} scene={MODEL_AT_WORK} />
    </header>
  );
}
