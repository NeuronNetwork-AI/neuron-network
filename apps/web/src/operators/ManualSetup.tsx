import { COMPUTER_NAMES } from "./computers.ts";
import { LinuxSteps } from "./LinuxSteps.tsx";
import { MacSteps } from "./MacSteps.tsx";
import { ManualFacts } from "./ManualFacts.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { useModelPick } from "./useModelPick.ts";
import { useOpenFromAddress } from "./useOpenFromAddress.ts";
import { WindowsSteps } from "./WindowsSteps.tsx";

function ComputerSwitch() {
  return (
    <div className="seg" role="radiogroup" aria-label="Your computer">
      {COMPUTER_NAMES.map(({ value, label }) => (
        <label key={value}>
          <input type="radio" name="manual-os" value={value} defaultChecked={value === "windows"} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

export function ManualSetup() {
  const details = useOpenFromAddress("#manual");
  const pick = useModelPick();
  return (
    <details className="manual" id="manual" ref={details}>
      <summary>
        <span className="manual__h" id="run-h">
          Set it up by hand
        </span>
        <span className="manual__sub">The same steps the setup gives an AI coding agent.</span>
      </summary>
      <div className="manual__body">
        <ComputerSwitch />
        <ModelPicker {...pick} />
        <WindowsSteps pick={pick} />
        <MacSteps pick={pick} />
        <LinuxSteps pick={pick} />
        <ManualFacts />
      </div>
    </details>
  );
}
