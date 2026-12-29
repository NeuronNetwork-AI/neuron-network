import { deviceStorage } from "../page/deviceStorage.ts";
import { marksFrom, noMarks } from "./marks.ts";
import type { Marks } from "./marks.ts";
import type { Sheet } from "./sheet.ts";

const tab = deviceStorage(() => sessionStorage);

const keyOf = ({ id }: Sheet) => `picks:${id}`;

export function recallMarks(sheet: Sheet): Marks {
  const text = tab.read(keyOf(sheet));
  if (text === null) return noMarks(sheet.lines.length);
  try {
    return marksFrom(JSON.parse(text), sheet.lines.length);
  } catch {
    return noMarks(sheet.lines.length);
  }
}

export function keepMarks(sheet: Sheet, marks: Marks): void {
  tab.write(keyOf(sheet), JSON.stringify(marks));
}

export function dropMarks(sheet: Sheet): void {
  tab.remove(keyOf(sheet));
}
