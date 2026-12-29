import type { ChangeEvent, KeyboardEvent } from "react";
import { typeDraft } from "../../composer/actions.ts";
import { pressKey } from "../../composer/pressKey.ts";
import { commandsFor } from "../../composer/commands.ts";
import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";
import { commandId } from "./commandId.ts";
import { fit } from "./fit.ts";
import { placeholderOf } from "./placeholder.ts";
import { useBox } from "./useBox.ts";

function caretToEnd(box: HTMLTextAreaElement): void {
  requestAnimationFrame(() => box.setSelectionRange(box.value.length, box.value.length));
}

export function MessageBox({ desk }: { readonly desk: Desk }) {
  const box = useBox(desk);
  const isOpen = usePart(desk, (state) => state.isOpen);
  const placeholder = usePart(desk, placeholderOf);
  const listed = usePart(desk, (state) =>
    state.isListingCommands ? commandsFor(state.draft)[state.commandAt]?.command : undefined,
  );
  const type = ({ target }: ChangeEvent<HTMLTextAreaElement>) => {
    typeDraft(desk, target.value);
    fit(target);
  };
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey: hasShift, nativeEvent, currentTarget } = event;
    const { isComposing } = nativeEvent;
    if (!pressKey(desk, { key, hasShift, isComposing })) return;
    event.preventDefault();
    if (key === "ArrowUp" || key === "ArrowDown") caretToEnd(currentTarget);
  };
  return (
    <textarea
      className="composer__input"
      id="cli-input"
      rows={1}
      maxLength={500}
      autoComplete="off"
      autoCapitalize="sentences"
      spellCheck
      enterKeyHint="send"
      placeholder={placeholder}
      disabled={!isOpen}
      aria-describedby="cli-hint"
      aria-activedescendant={listed && commandId(listed)}
      ref={box}
      onChange={type}
      onKeyDown={press}
    />
  );
}
