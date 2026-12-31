import { shortAddress } from "../../wallet/address.ts";

export const EXPLORER = "/explorer/?network=live#/";

type ExplorerLinkProps = {
  readonly hash: string;
  readonly text?: string;
  readonly id?: string;
};

export function ExplorerLink({ hash, text, id }: ExplorerLinkProps) {
  return (
    <a href={`${EXPLORER}${hash}`} target="_blank" rel="noopener">
      {text ?? shortAddress(id ?? "")}
    </a>
  );
}
