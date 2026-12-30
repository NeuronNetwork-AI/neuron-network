export type StoredEntry = Record<string, unknown>;
export type PageLine =
  | { type: "start"; chain: string | undefined; genesis: string | undefined; program: string | undefined; model: string | undefined; sha256: string | undefined; next: string | undefined }
  | { type: "chapter"; chapter: number; opening: string | undefined }
  | { type: "line"; n: number; who: string | undefined; line: string }
  | { type: "pass"; n: number; who: string | undefined }
  | { type: "other"; what: string };

export const isEntry = (value: unknown): value is StoredEntry => typeof value === "object" && value !== null;

const field = (value: unknown): string => (value === undefined || value === null ? "" : String(value).replace(/[\t\r\n]+/g, " "));
const row = (...values: unknown[]): string => values.map(field).join("\t");

export function textLine(entry: unknown): string {
  if (!isEntry(entry)) return "X\t";
  const speaker = entry["name"] || entry["who"];
  switch (entry["type"]) {
    case "start": {
      const model = isEntry(entry["model"]) ? entry["model"] : {};
      return row("S", entry["chain"], entry["genesis"], entry["program"], model["name"], model["sha256"], entry["next"]);
    }
    case "chapter":
      return row("C", entry["chapter"], entry["opening"]);
    case "line":
      return row("L", entry["n"], speaker, entry["line"]);
    case "pass":
      return row("P", entry["n"], speaker);
    default:
      return row("X", entry["type"]);
  }
}

function parseLine(line: string): PageLine {
  const [kind, first, second, ...rest] = line.split("\t");
  switch (kind) {
    case "S": {
      const [program, model, sha, next] = rest;
      return { type: "start", chain: first, genesis: second, program, model, sha256: sha, next };
    }
    case "C":
      return { type: "chapter", chapter: Number(first), opening: second };
    case "L":
      return { type: "line", n: Number(first), who: second, line: rest.join("\t") };
    case "P":
      return { type: "pass", n: Number(first), who: second };
    default:
      return { type: "other", what: first || "" };
  }
}

export const parseText = (text: Buffer): PageLine[] => text.toString("utf8").split("\n").filter(Boolean).map(parseLine);
