import { ActionSymbols } from "./ActionSymbols.tsx";
import { ChainSymbols } from "./ChainSymbols.tsx";
import { MenuSymbols } from "./MenuSymbols.tsx";

export function Sprite() {
  return (
    <svg className="sprite" aria-hidden="true" focusable="false">
      <MenuSymbols />
      <ActionSymbols />
      <ChainSymbols />
    </svg>
  );
}
