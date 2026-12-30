export type Pressed = {
  readonly key: string;
  readonly hasShift: boolean;
  readonly isComposing: boolean;
  readonly isListingCommands: boolean;
};

export type KeyAction =
  | { readonly kind: "move-command"; readonly by: 1 | -1 }
  | { readonly kind: "run-command" }
  | { readonly kind: "close-commands" }
  | { readonly kind: "send" }
  | { readonly kind: "swallow" }
  | { readonly kind: "empty" }
  | { readonly kind: "recall"; readonly direction: "older" | "newer" }
  | { readonly kind: "type" };

const TYPE: KeyAction = { kind: "type" };

function commandKey(key: string): KeyAction | null {
  if (key === "ArrowDown") return { kind: "move-command", by: 1 };
  if (key === "ArrowUp") return { kind: "move-command", by: -1 };
  if (key === "Enter" || key === "Tab") return { kind: "run-command" };
  return key === "Escape" ? { kind: "close-commands" } : null;
}

function boxKey({ key, hasShift }: Pressed): KeyAction {
  if (key === "Enter") return { kind: hasShift ? "swallow" : "send" };
  if (key === "Escape") return { kind: "empty" };
  if (key === "ArrowUp") return { kind: "recall", direction: "older" };
  return key === "ArrowDown" ? { kind: "recall", direction: "newer" } : TYPE;
}

export function keyAction(pressed: Pressed): KeyAction {
  if (pressed.isComposing) return TYPE;
  const listed = pressed.isListingCommands ? commandKey(pressed.key) : null;
  return listed ?? boxKey(pressed);
}

export function wrapped(index: number, by: number, count: number): number {
  return (index + by + count) % count;
}
