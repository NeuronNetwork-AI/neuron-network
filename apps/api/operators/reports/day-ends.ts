import fs from "node:fs";
import { z } from "zod";
import { writeWhole } from "../../wallet-gate/index.ts";
import { daysBefore, lastBefore } from "./days.ts";
import type { BlockTimes, Day } from "./days.ts";

export type Block = { blockhash: string; stateRoot: string };
export type Blocks = BlockTimes & { block: (slot: number) => Promise<Block | null> };
export type DayEnd = Block & { day: Day; slot: number };

const DayEnd = z.object({ day: z.iso.date(), slot: z.int().nonnegative(), blockhash: z.string(), stateRoot: z.string() });
const Kept = z.object({ chain: z.string(), ends: z.array(DayEnd) });
const KEPT_DAYS = 31;

type Setup = { file: string; chain: string; blocks: Blocks };

function readEnds(file: string, chain: string): DayEnd[] {
  if (!fs.existsSync(file)) return [];
  try {
    const kept = Kept.parse(JSON.parse(fs.readFileSync(file, "utf8")));
    return kept.chain === chain ? kept.ends : [];
  } catch {
    return [];
  }
}

export class DayEnds {
  readonly #setup: Setup;
  #ends: DayEnd[];

  constructor(setup: Setup) {
    this.#setup = setup;
    this.#ends = readEnds(setup.file, setup.chain);
  }

  before(day: Day): DayEnd | null {
    return this.#ends.find((end) => end.day === day) ?? null;
  }

  at(slot: number): DayEnd | null {
    return this.#ends.find((end) => end.slot === slot) ?? null;
  }

  isBeforeAll(slot: number): boolean {
    return this.#ends.every((end) => slot < end.slot);
  }

  async note(today: Day): Promise<void> {
    if (this.before(today)) return;
    const { file, chain, blocks } = this.#setup;
    const slot = await lastBefore(today, blocks);
    const block = slot === null ? null : await blocks.block(slot);
    if (slot === null || !block || this.before(today)) return;
    const first = daysBefore(today, KEPT_DAYS);
    this.#ends = [...this.#ends.filter(({ day }) => day >= first), { day: today, slot, ...block }];
    writeWhole(file, JSON.stringify({ chain, ends: this.#ends }));
  }
}
