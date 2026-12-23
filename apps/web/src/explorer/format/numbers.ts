export function num(value: number | bigint): string {
  return Number(value).toLocaleString();
}

export function plural(count: number | bigint, one: string, many = `${one}s`): string {
  return `${num(count)} ${Number(count) === 1 ? one : many}`;
}

export function sol(lamports: number | bigint): string {
  const amount = (Number(lamports) / 1e9).toFixed(9).replace(/0+$/, "").replace(/\.$/, "");
  return `${amount} SOL`;
}

export function q16(value: number): string {
  return (value / 65536).toFixed(2);
}

export function shortened(text: string, kept = 6): string {
  return text.length > kept * 2 + 1 ? `${text.slice(0, kept)}…${text.slice(-kept)}` : text;
}
