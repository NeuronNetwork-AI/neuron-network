import { LinkForm } from "./LinkForm.tsx";
import { LinkSteps } from "./LinkSteps.tsx";
import { MachineRules } from "./MachineRules.tsx";
import { MachineTable } from "./MachineTable.tsx";
import { StatusForm } from "./StatusForm.tsx";
import { useHolderMinimum } from "./useHolderMinimum.ts";
import { useYourMachines } from "./useYourMachines.ts";

export function YourMachines() {
  const { note, machines, isConnected } = useYourMachines();
  const minimum = useHolderMinimum();
  return (
    <section className="card panel mine" aria-labelledby="mine-h" id="mine">
      <div className="panel__top">
        <h2 className="panel__h" id="mine-h">
          Your machines
        </h2>
      </div>
      <p className="mine__lede">
        Once you link a machine to your wallet, it is let in automatically when it has passed its
        card check and your wallet holds enough NEURON. <span>{minimum}</span> Signing is free and
        moves no funds.
      </p>
      <div className="mine__grid">
        <div className="mine__link">
          <LinkSteps />
          <p className="status__answer" role="status" hidden={note === null}>
            {note}
          </p>
          <LinkForm isShown={isConnected} />
        </div>
        <div className="mine__list">
          <MachineTable machines={machines} />
          <StatusForm />
        </div>
      </div>
      <MachineRules />
    </section>
  );
}
