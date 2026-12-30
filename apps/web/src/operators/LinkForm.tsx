import { useState } from "react";
import type { FormEvent } from "react";
import { CopyButton } from "../chrome/CopyButton.tsx";
import { Scroller } from "../page/Scroller.tsx";
import { useServices } from "../page/services.ts";
import { trimmedField } from "./fieldValue.ts";
import { linkMachine } from "./linkMachine.ts";

type Linking = {
  readonly answer: string | null;
  readonly command: string;
  readonly isCommandShown: boolean;
};

const UNSENT: Linking = { answer: null, command: "", isCommandShown: false };
const APPROVE = "Approve the message in your wallet. Signing it is free and moves no funds.";

function useLinking() {
  const { server, wallet } = useServices();
  const [linking, setLinking] = useState(UNSENT);
  const say = (answer: string) =>
    setLinking((shown) => ({ ...shown, answer, isCommandShown: false }));
  const link = async (machine: string) => {
    say("Preparing…");
    const onAskToSign = () => say(APPROVE);
    const outcome = await linkMachine({ server, wallet: wallet.current(), machine, onAskToSign });
    if (outcome.kind === "not-linked") return say(outcome.answer);
    setLinking({ answer: outcome.answer, command: outcome.command, isCommandShown: true });
  };
  return { linking, link };
}

export function LinkForm({ isShown }: { readonly isShown: boolean }) {
  const { linking, link } = useLinking();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void link(trimmedField(event.currentTarget, "machine"));
  };
  return (
    <form className="status" hidden={!isShown} onSubmit={submit}>
      <label htmlFor="link-machine">Your machine&apos;s address</label>
      <input
        id="link-machine"
        name="machine"
        type="text"
        autoComplete="off"
        spellCheck={false}
        required
      />
      <button type="submit" className="btn btn--primary">
        Sign and show the command
      </button>
      <p className="status__answer" role="status" hidden={linking.answer === null}>
        {linking.answer}
      </p>
      <div className="cmd" hidden={!linking.isCommandShown}>
        <CopyButton text={linking.command} />
        <Scroller tag="pre">
          <code>{linking.command}</code>
        </Scroller>
      </div>
    </form>
  );
}
