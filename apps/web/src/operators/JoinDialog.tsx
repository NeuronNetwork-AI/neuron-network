import { useCopyAnswer } from "../chrome/CopyButton.tsx";
import { CloseButton } from "../page/CloseButton.tsx";
import { reachByTab } from "./dialogFocus.ts";
import { JoinChoices } from "./JoinChoices.tsx";
import { setupPrompt } from "./setupPrompt.ts";
import { useCloseFromBackdrop } from "../page/useCloseFromBackdrop.ts";
import type { JoinChoice, JoinSetup } from "./useJoinSetup.ts";

const COPY_ANSWER = { refused: "Select it and copy", shownMs: 1_800 };

function promptFor({ write, check, computer, background }: JoinChoice): string {
  if (computer === null || (!write && !check)) return "";
  return setupPrompt({ write, check, computer, background });
}

function SetupToPaste({ choice }: Pick<JoinSetup, "choice">) {
  const { answer, copy } = useCopyAnswer(COPY_ANSWER);
  const prompt = promptFor(choice);
  return (
    <div className="join__out">
      <pre className="join__prompt" ref={reachByTab} aria-label="The setup to paste">
        {prompt}
      </pre>
      <button
        type="button"
        className="btn btn--primary join__copy"
        disabled={!choice.write && !choice.check}
        onClick={() => copy(prompt)}
      >
        {answer ?? "Copy the setup"}
      </button>
    </div>
  );
}

export function JoinDialog({ dialog, choice, change }: Omit<JoinSetup, "open">) {
  useCloseFromBackdrop(dialog);
  return (
    <dialog className="join glass" aria-labelledby="join-h" ref={dialog}>
      <div className="join__head">
        <h2 id="join-h">Join the network</h2>
        <CloseButton onClose={() => dialog.current?.close()} />
      </div>
      <p className="join__lede">
        Choose what your computer does. The setup below changes with your choices. Paste it into an
        AI coding agent on that computer.
      </p>
      <JoinChoices choice={choice} change={change} />
      <SetupToPaste choice={choice} />
    </dialog>
  );
}
