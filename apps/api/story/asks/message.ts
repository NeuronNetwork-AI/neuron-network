import { QUESTION_MAX_CHARS } from "../../moderation/index.ts";

const HEADER = "Neuron Network: a question for the live story";
const FOOTER = "Signing this costs nothing and moves no funds. The question is public.";

export type AskMessage = { to: string; text: string; wallet: string; chain: string; time: string };

export function buildMessage({ to, text, wallet, chain, time }: AskMessage): string {
  return `${HEADER}\n\nTo: ${to}\nQuestion: ${text}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

const MESSAGE = new RegExp(`^${HEADER}\\n\\nTo: ([A-Za-z]{1,24})\\nQuestion: ([^\\n]{1,${QUESTION_MAX_CHARS}})\\n\\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nChain: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nTime: (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)\\n\\n${FOOTER.replace(/\./g, "\\.")}$`);

export function parseMessage(message: unknown): AskMessage | null {
  const found = typeof message === "string" ? MESSAGE.exec(message) : null;
  if (!found) return null;
  const [, to = "", text = "", wallet = "", chain = "", time = ""] = found;
  return { to, text, wallet, chain, time };
}
