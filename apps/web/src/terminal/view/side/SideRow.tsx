import type { ReactNode } from "react";

type SideLinkProps = {
  readonly href: string;
  readonly rel?: string;
  readonly target?: string;
  readonly children: ReactNode;
};

export function SideLink({ href, rel, target, children }: SideLinkProps) {
  return (
    <a className="side__row" href={href} rel={rel} target={target}>
      <span className="side__text">{children}</span>
    </a>
  );
}

type SideButtonProps = {
  readonly onPress: () => void;
  readonly children: ReactNode;
};

export function SideButton({ onPress, children }: SideButtonProps) {
  return (
    <button className="side__row" type="button" onClick={onPress}>
      <span className="side__text">{children}</span>
    </button>
  );
}
