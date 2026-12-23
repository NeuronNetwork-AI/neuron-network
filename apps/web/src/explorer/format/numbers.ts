export function num(value: number | bigint): string {
  return value.toLocaleString();
}

export function plural(count: number | bigint, one: string, many = `${one}s`): string {
  return `${num(count)} ${Number(count) === 1 ? one : many}`;
}

const LAMPORT_DIGITS = 9;

function inSol(lamports: number | bigint): string {
  if (typeof lamports === "number") return (lamports / 1e9).toFixed(LAMPORT_DIGITS);
  const digits = lamports.toString().padStart(LAMPORT_DIGITS + 1, "0");
  return `${digits.slice(0, -LAMPORT_DIGITS)}.${digits.slice(-LAMPORT_DIGITS)}`;
}

export function sol(lamports: number | bigint): string {
  const amount = inSol(lamports).replace(/0+$/, "").replace(/\.$/, "");
  return `${amount} SOL`;
}

export function q16(value: number): string {
  return (value / 65536).toFixed(2);
}

export function shortened(text: string, kept = 6): string {
  return text.length > kept * 2 + 1 ? `${text.slice(0, kept)}…${text.slice(-kept)}` : text;
}
