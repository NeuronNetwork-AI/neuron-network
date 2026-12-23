import type { ReactNode } from "react";

type TermProps = {
  readonly name: string;
  readonly isHidden?: boolean | undefined;
  readonly children: ReactNode;
};

export function Term({ name, isHidden, children }: TermProps) {
  return (
    <>
      <dt hidden={isHidden}>{name}</dt>
      <dd hidden={isHidden}>{children}</dd>
    </>
  );
}
