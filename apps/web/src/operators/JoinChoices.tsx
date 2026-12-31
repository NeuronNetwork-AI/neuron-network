import type { ComponentProps, ReactNode } from "react";
import { COMPUTER_NAMES } from "./computers.ts";
import { takeFocusWhenOpened } from "./dialogFocus.ts";
import type { JoinSetup } from "./useJoinSetup.ts";

type JoinChoicesProps = Pick<JoinSetup, "choice" | "change">;

type CheckChoiceProps = {
  readonly box: ComponentProps<"input">;
  readonly isAlone?: boolean;
  readonly children: ReactNode;
};

function CheckChoice({ box, isAlone = false, children }: CheckChoiceProps) {
  return (
    <label className={isAlone ? "join__choice join__choice--solo" : "join__choice"}>
      <input type="checkbox" {...box} />
      {children}
    </label>
  );
}

function Jobs({ choice, change }: JoinChoicesProps) {
  return (
    <fieldset className="join__group">
      <legend>What it does</legend>
      <CheckChoice
        box={{
          name: "write",
          checked: choice.write,
          ref: takeFocusWhenOpened,
          onChange: (event) => change({ write: event.target.checked }),
        }}
      >
        <span>
          <b>Write answers</b>
          <small>Your computer runs the language model on its graphics card.</small>
        </span>
      </CheckChoice>
      <CheckChoice
        box={{
          name: "check",
          checked: choice.check,
          onChange: (event) => change({ check: event.target.checked }),
        }}
      >
        <span>
          <b>Check the chain</b>
          <small>
            Your computer keeps a copy of the chain and runs every block again. Any computer can do
            this.
          </small>
        </span>
      </CheckChoice>
      <p className="join__note" hidden={choice.write || choice.check}>
        Choose at least one of these.
      </p>
    </fieldset>
  );
}

function Computers({ choice, change }: JoinChoicesProps) {
  return (
    <fieldset className="join__group">
      <legend>Your computer</legend>
      <div className="seg">
        {COMPUTER_NAMES.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name="computer"
              value={value}
              checked={choice.computer === value}
              onChange={() => change({ computer: value })}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function JoinChoices({ choice, change }: JoinChoicesProps) {
  return (
    <form className="join__form" onSubmit={(event) => event.preventDefault()}>
      <Jobs choice={choice} change={change} />
      <Computers choice={choice} change={change} />
      <CheckChoice
        isAlone
        box={{
          name: "background",
          checked: choice.background,
          onChange: (event) => change({ background: event.target.checked }),
        }}
      >
        <span>
          <b>Keep it running</b>
          <small>It runs in the background and starts again after a restart.</small>
        </span>
      </CheckChoice>
    </form>
  );
}
