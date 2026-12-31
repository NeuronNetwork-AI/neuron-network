import type { ReactNode } from "react";

type StatProps = {
  readonly name: string;
  readonly hint?: ReactNode;
  readonly small?: boolean;
  readonly children: ReactNode;
};

export function Stat({ name, hint, small, children }: StatProps) {
  return (
    <div className="stat">
      <dt>{name}</dt>
      <dd className={small ? "small" : undefined}>
        {children}
        {hint ? <span className="stat__hint">{hint}</span> : null}
      </dd>
    </div>
  );
}
