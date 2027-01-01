import { LinkForm } from "./LinkForm.tsx";
import { LinkSteps } from "./LinkSteps.tsx";
import { MachineTable } from "./MachineTable.tsx";
import { StatusForm } from "./StatusForm.tsx";
import { useHolderMinimum } from "./useHolderMinimum.ts";
import { useYourMachines } from "./useYourMachines.ts";

export function YourMachines() {
  const { note, machines, isConnected, asksToSignIn, signIn } = useYourMachines();
  const minimum = useHolderMinimum();
  return (
    <section className="card panel mine" aria-labelledby="mine-h" id="mine">
      <div className="mine__top">
        <h2 className="panel__h" id="mine-h">
          Your machines
        </h2>
        <p className="mine__lede">
          Link each machine to your wallet, whichever job it does. One that writes answers is let in
          once it passes its card check and your wallet holds enough NEURON. <span>{minimum}</span>
        </p>
      </div>
      <LinkSteps />
      <p className="status__answer" role="status" hidden={note === null}>
        {note}
      </p>
      <button type="button" className="btn btn--secondary" hidden={!asksToSignIn} onClick={signIn}>
        Sign in to see your machines
      </button>
      <LinkForm isShown={isConnected} />
      <MachineTable machines={machines} />
      <StatusForm />
    </section>
  );
}
