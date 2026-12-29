export type ShownNumber =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "time"; readonly unix: number }
  | { readonly kind: "money"; readonly amount: string; readonly raw: string }
  | { readonly kind: "seconds"; readonly text: string; readonly aside: string | undefined };

const ASIDES = new Map([
  [604800n, "(1 week)"],
  [86400n, "(1 day)"],
]);

const isTime = (name: string, value: bigint) =>
  /(_at|_start|timestamp)$/.test(name) && value > 1_000_000_000n && value < 100_000_000_000n;

function money(value: bigint, decimals: number): ShownNumber {
  const unit = 10n ** BigInt(decimals);
  const fraction = (value % unit).toString().padStart(decimals, "0");
  const trimmed = fraction.replace(/0+$/, "").padEnd(2, "0");
  const amount = `${(value / unit).toLocaleString()}.${trimmed}`;
  return { kind: "money", amount, raw: value.toLocaleString() };
}

export function shownNumber(
  value: number | bigint,
  name: string,
  decimals: number | undefined,
): ShownNumber {
  const exact = BigInt(value);
  if (isTime(name, exact)) return { kind: "time", unix: Number(exact) };
  if (decimals !== undefined && /(amount|limit|threshold|spent)/.test(name)) {
    return money(exact, decimals);
  }
  if (/period_seconds|challenge_period/.test(name)) {
    const text = `${exact.toLocaleString()} s`;
    return { kind: "seconds", text, aside: ASIDES.get(exact) };
  }
  return { kind: "text", text: exact.toLocaleString() };
}
