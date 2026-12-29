import type { Desk } from "../../desk/Desk.ts";
import { titleOf } from "../../desk/title.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";

export function TopTitle({ desk }: { readonly desk: Desk }) {
  const title = usePart(desk, titleOf);
  return (
    <>
      <p className="top__title" hidden={!title}>
        {title}
      </p>
      <span className="top__public" hidden={!title}>
        <Icon name="globe" />
        Public on chain
      </span>
    </>
  );
}
