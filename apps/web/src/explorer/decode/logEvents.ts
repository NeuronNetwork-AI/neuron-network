import { fromBase64 } from "../bytes/encodings.ts";
import type { LoadedProgram, Programs } from "../programs/loadPrograms.ts";
import { decodeEvent } from "./event.ts";
import type { ProgramEvent } from "./event.ts";
import { programLogs } from "./programLogs.ts";
import type { LogLine } from "./programLogs.ts";

export type AttributedEvent = ProgramEvent & { readonly program: string };

function eventIn(programs: Programs, { program, line }: LogLine): AttributedEvent | null {
  const owner: LoadedProgram | undefined = programs.get(program ?? "");
  const encoded = /^Program data: (.+)$/.exec(line)?.[1];
  const data = owner && encoded !== undefined ? fromBase64(encoded) : null;
  const event = owner && data ? decodeEvent(owner, data) : undefined;
  return owner && event ? { ...event, program: owner.label } : null;
}

export function logEvents(logs: readonly string[], programs: Programs): AttributedEvent[] {
  return programLogs(logs)
    .map((line) => eventIn(programs, line))
    .filter((event) => event !== null);
}
