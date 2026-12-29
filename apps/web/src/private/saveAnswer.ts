import type { Answered } from "../../../../packages/private-question/ask/index.ts";
import { download } from "./download.ts";

export type Kept = "with-words" | "receipt-alone";

const NAMES: Readonly<Record<Kept, string>> = {
  "with-words": "private-answer.json",
  "receipt-alone": "private-receipt.json",
};

export async function saveAnswer(answered: Answered, kept: Kept): Promise<void> {
  const { writeReceipt, writeShown } =
    await import("../../../../packages/private-question/receipt/index.ts");
  const { receipt, signatures, sent, answer } = answered;
  const shown = { receipt, signatures, sent, answer, block: null };
  const write = kept === "with-words" ? writeShown : writeReceipt;
  download(NAMES[kept], write(shown));
}
