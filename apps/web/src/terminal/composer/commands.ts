export type CommandLine = {
  readonly command: string;
  readonly what: string;
};

export const COMMANDS: readonly CommandLine[] = [
  { command: "/new", what: "Start a new conversation. The model forgets this one." },
  { command: "/session", what: "Show the account on chain that holds this conversation." },
  { command: "/clear", what: "Clear the screen. The conversation carries on." },
  { command: "/wallet", what: "Connect your wallet, or disconnect it." },
  { command: "/help", what: "List the commands." },
];

export function commandsFor(draft: string): readonly CommandLine[] {
  if (!/^\/\S*$/.test(draft)) return [];
  return COMMANDS.filter(({ command }) => command.startsWith(draft.toLowerCase()));
}

export const commandNamed = (line: string) => line.trim().split(/\s+/)[0]?.toLowerCase() ?? "";

export const messageFrom = (draft: string) => draft.replace(/\s+/g, " ").trim();
