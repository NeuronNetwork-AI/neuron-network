const randomRank = (): bigint => crypto.getRandomValues(new BigUint64Array(1))[0] ?? 0n;
const byRank = (one: { rank: bigint }, other: { rank: bigint }): number => (one.rank < other.rank ? -1 : 1);

export function shuffled<Item>(items: readonly Item[]): Item[] {
  return items
    .map((item) => ({ item, rank: randomRank() }))
    .sort(byRank)
    .map(({ item }) => item);
}
