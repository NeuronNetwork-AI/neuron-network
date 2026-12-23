const HEADER = "Neuron Network: sign in as a NEURON holder";
const FOOTER = "Signing this costs nothing and moves no funds. It shows that this wallet is yours.";
const MAX_CHARS = 600;
const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const ISO_TIME = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z";
const SIGN_IN = new RegExp(`^${HEADER}\\n\\nWallet: (${ADDRESS})\\nChain: (${ADDRESS})\\nTime: (${ISO_TIME})\\n\\n${FOOTER}$`);

export type SignInFields = { wallet: string; chain: string; time: string };

export function buildSignIn({ wallet, chain, time }: SignInFields): string {
  return `${HEADER}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

export function parseSignIn(message: unknown): SignInFields | null {
  const [, wallet, chain, time] = (typeof message === "string" && message.length < MAX_CHARS && SIGN_IN.exec(message)) || [];
  return wallet && chain && time ? { wallet, chain, time } : null;
}
