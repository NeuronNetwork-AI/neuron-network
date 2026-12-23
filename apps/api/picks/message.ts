import crypto from "node:crypto";

export const SHEET_LINES = 10;
export const PICKS = ["good", "not good", "not sure"] as const;
const HEADER = "Neuron Network: my picks on the live story";
const FOOTER = "Signing this costs nothing and moves no funds. Your picks and wallet address are public.";
const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const TIME = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z";

const MESSAGE = new RegExp(
  `^${HEADER}\\n\\n((?:Line \\d{1,12}: (?:${PICKS.join("|")})\\n){${SHEET_LINES}})Sheet: ([0-9a-f]{64})\\n\\nWallet: (${ADDRESS})\\nChain: (${ADDRESS})\\nTime: (${TIME})\\n\\n${FOOTER.replaceAll(".", "\\.")}$`,
);
const PICKED_LINE = /^Line (\d+): (.+)$/gm;

export type ReaderPick = (typeof PICKS)[number];
export type PicksMessage = { picks: { n: number; pick: ReaderPick }[]; sheet: string; wallet: string; chain: string; time: string };

export const isPick = (value: unknown): value is ReaderPick => PICKS.some((pick) => pick === value);
export const isMark = (pick: ReaderPick): boolean => pick !== "not sure";

export const sheetId = (lineHashes: string[]): string => crypto.createHash("sha256").update(lineHashes.join("\n")).digest("hex");

export function buildMessage({ picks, sheet, wallet, chain, time }: PicksMessage): string {
  const lines = picks.map(({ n, pick }) => `Line ${n}: ${pick}`).join("\n");
  return `${HEADER}\n\n${lines}\nSheet: ${sheet}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

export function parseMessage(message: unknown): PicksMessage | null {
  const found = typeof message === "string" ? MESSAGE.exec(message) : null;
  if (!found) return null;
  const [, lines = "", sheet = "", wallet = "", chain = "", time = ""] = found;
  const picks = [...lines.matchAll(PICKED_LINE)].flatMap(([, n, pick]) => (isPick(pick) ? { n: Number(n), pick } : []));
  const said = { picks, sheet, wallet, chain, time };
  return buildMessage(said) === message ? said : null;
}
