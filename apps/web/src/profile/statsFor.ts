import type { Counts } from "./profile.ts";

export type Stat = {
  readonly value: string;
  readonly label: string;
};

function stat(count: number, one: string, many: string): Stat {
  return { value: count.toLocaleString("en-US"), label: count === 1 ? one : many };
}

export function statsFor(counts: Counts, isMine: boolean): readonly Stat[] {
  const whose = isMine ? "your" : "its";
  return [
    stat(counts.visits, "visit to the story", "visits to the story"),
    stat(counts.said, `line ${whose} character said`, `lines ${whose} character said`),
    stat(counts.asked, "question asked", "questions asked"),
    stat(counts.marked, "line marked", "lines marked"),
  ];
}
