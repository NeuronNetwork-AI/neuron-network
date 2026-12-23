import { grouped } from "./wording.ts";
import type { Writer } from "./writer.ts";

const BYTES_IN_GB = 2 ** 30;

type Cards = Pick<Writer, "cards" | "cardBytes" | "shared">;

function memoryText({ cardBytes, shared }: Cards): string {
  if (!cardBytes) return "";
  return ` (${grouped(Math.round(cardBytes / BYTES_IN_GB))} GB${shared ? " shared" : ""})`;
}

export function cardsText(writer: Cards): string {
  const count = writer.cards === 1 ? "1 GPU" : `${grouped(writer.cards)} GPUs`;
  return `${count}${memoryText(writer)}`;
}

export function cardsFact(writer: Cards): string {
  return `${grouped(writer.cards)}${memoryText(writer)}, as the machine says`;
}
