const SHOWN_DECIMALS = 6;
const ONE_CENT = 0.01;

export type TestDay = { ms: number; minWhole: number };

export type Verdict =
  | { ok: boolean; amount: bigint; min: null; value: null; testDay: { holds: string; needs: number } }
  | { ok: boolean; amount: bigint; min: null; value: null }
  | { ok: boolean; amount: bigint; min: number; value: number | null };

const dollars = (usd: number): string => `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`;
const worth = (usd: number): string => (usd < ONE_CENT ? "less than $0.01" : `about $${usd.toFixed(2)}`);

function wholeTokens(amount: bigint, decimals: number): string {
  const text = (Number(amount) / 10 ** decimals).toFixed(Math.min(decimals, SHOWN_DECIMALS));
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

export function testDayVerdict(amount: bigint, minWhole: number, decimals: number): Verdict {
  const needed = BigInt(Math.round(minWhole * 10 ** decimals));
  return { ok: amount >= needed, amount, min: null, value: null, testDay: { holds: wholeTokens(amount, decimals), needs: minWhole } };
}

function holdsAndNeeds(verdict: Verdict, now: string): { holds: string; opensTo: string } {
  if ("testDay" in verdict) return { holds: `${verdict.testDay.holds} NEURON${now}`, opensTo: `During its test day the model is open to wallets that hold at least ${verdict.testDay.needs} NEURON.` };
  if (verdict.min === null) return { holds: "", opensTo: "The model is open to wallets that do." };
  return { holds: `${worth(verdict.value ?? 0)} of NEURON${now}`, opensTo: `The model is open to wallets that hold at least ${dollars(verdict.min)} of it.` };
}

export function whyTurnedAway(verdict: Verdict, { passInUse }: { passInUse: boolean }): string {
  const { holds, opensTo } = holdsAndNeeds(verdict, passInUse ? " now" : "");
  return `This wallet ${verdict.amount === 0n ? `doesn't hold any NEURON${passInUse ? " right now" : ""}` : `holds ${holds}`}. ${opensTo}`;
}
