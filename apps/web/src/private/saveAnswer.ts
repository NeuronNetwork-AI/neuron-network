import type { Answered } from "../../../../packages/private-question/ask/index.ts";

export type Kept = "with-words" | "receipt-alone";

const NAMES: Readonly<Record<Kept, string>> = {
  "with-words": "private-answer.json",
  "receipt-alone": "private-receipt.json",
};

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function saveAnswer(answered: Answered, kept: Kept): Promise<void> {
  const { writeReceipt, writeShown } =
    await import("../../../../packages/private-question/receipt/index.ts");
  const { receipt, signatures, sent, answer } = answered;
  const shown = { receipt, signatures, sent, answer, block: null };
  const write = kept === "with-words" ? writeShown : writeReceipt;
  download(NAMES[kept], write(shown));
}
