const END = "<|im_end|>";

export type ChatMessage = readonly [role: string, content: string];
export type ChatRow = { readonly who: string; readonly text: string };

export const CHAT_ROLES: ReadonlyMap<string, string> = new Map([
  ["system", "Setup"],
  ["user", "Asked"],
  ["assistant", "Answered"],
]);

export function chatMessages(all: string): ChatMessage[] | null {
  if (!all.includes(END)) return null;
  return all
    .split(END)
    .map((message) => message.replace(/^\n/, ""))
    .filter(Boolean)
    .map((message) => {
      const newline = message.indexOf("\n");
      return newline < 0 ? [message, ""] : [message.slice(0, newline), message.slice(newline + 1)];
    });
}

export function chatQuestion(text: string | null): string | null {
  return /user\n([\s\S]*?)<\|im_end\|>/.exec(text ?? "")?.[1] ?? null;
}

export function chatRows(all: string): ChatRow[] | null {
  const chat = chatMessages(all.replace(/<\|im_start\|>/g, ""));
  if (!chat) return null;
  const rows = chat.flatMap(([role, content]) => {
    const who = CHAT_ROLES.get(role);
    return who && content.trim() ? [{ who, text: content.trim() }] : [];
  });
  return rows.length > 0 ? rows : null;
}
