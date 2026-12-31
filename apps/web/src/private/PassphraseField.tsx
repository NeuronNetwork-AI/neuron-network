import type { ReactNode } from "react";

const SHORTEST = 12;

type PassphraseFieldProps = {
  readonly id: string;
  readonly isNew: boolean;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
};

export const canBePassphrase = (text: string): boolean => text.length >= SHORTEST;

export function PassphraseField({ id, isNew, value, onChange, children }: PassphraseFieldProps) {
  return (
    <div className="keep__field">
      <label htmlFor={id}>{children}</label>
      <input
        id={id}
        className="talk__box"
        type="password"
        autoComplete={isNew ? "new-password" : "current-password"}
        value={value}
        onChange={({ target }) => onChange(target.value)}
      />
    </div>
  );
}
