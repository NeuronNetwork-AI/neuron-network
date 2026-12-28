import { Scroller } from "../page/Scroller.tsx";
function Terminal() {
  return (
    <figure className="term" aria-label="What the program prints when it starts">
      <div className="term__bar" aria-hidden="true">
        <i />
        <i />
        <i />
        <span>neuron-node write</span>
      </div>
      <Scroller tag="pre" className="term__body">
        <span className="term__dim">made this operator&apos;s key:</span>
        {" AB8h…zbVP\n"}
        <span className="term__dim">got model</span>
        {" FDmz…8JWp"}
        <span className="term__dim">: sha256 as the chain says</span>
        {"\n"}
        <span className="term__dim">model ready in 4.9s, on</span>
        {" NVIDIA GeForce RTX 4060\n"}
        <span className="term__ok">writing for https://neuronnetwork.dev</span>
      </Scroller>
    </figure>
  );
}

export function Hero({ onJoin }: { readonly onJoin: () => void }) {
  return (
    <header className="ops__head">
      <div className="ops__copy">
        <h1>Help run the network</h1>
        <p className="lead">
          A computer with a graphics card can write the language model&apos;s answers for Neuron
          Network, and any computer can keep a copy of the chain and check it. Choose which of the
          two your computer will do, then paste the setup into an AI coding agent, which sets the
          machine up for you. You don&apos;t need an account.
        </p>
        <div className="ops__actions">
          <button type="button" className="btn btn--primary" onClick={onJoin}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>Join the network</span>
          </button>
        </div>
        <p className="ops__note">
          To set it up by hand, follow <a href="#manual">the steps below</a>.
        </p>
      </div>
      <Terminal />
    </header>
  );
}
