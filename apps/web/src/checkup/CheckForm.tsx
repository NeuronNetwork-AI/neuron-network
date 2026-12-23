import type { ClipboardEvent, FormEvent, RefObject } from "react";
import { isAddress } from "./base58.ts";
import { MineButton } from "./MineButton.tsx";

type CheckFormProps = {
  readonly input: RefObject<HTMLInputElement | null>;
  readonly isBusy: boolean;
  readonly check: (typed: string) => void;
  readonly checkAddress: (address: string) => void;
};

export function CheckForm({ input, isBusy, check, checkAddress }: CheckFormProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    check(input.current?.value ?? "");
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").trim();
    if (event.currentTarget.value.trim() !== "" || !isAddress(pasted)) return;
    event.preventDefault();
    checkAddress(pasted);
  };
  return (
    <form className="card cu__form" noValidate onSubmit={submit}>
      <label className="cu__label" htmlFor="address">
        Solana address
      </label>
      <div className="cu__row">
        <input
          id="address"
          name="address"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Paste a wallet address"
          aria-describedby="address-note"
          ref={input}
          onPaste={paste}
        />
        <button className="btn btn--primary" type="submit" disabled={isBusy}>
          Check
        </button>
      </div>
      <MineButton onFound={checkAddress} />
      <p className="cu__note" id="address-note">
        We read the address&apos;s last 500 transactions through Helius, a Solana data provider. We
        don&apos;t keep a record of the addresses checked.
      </p>
    </form>
  );
}
