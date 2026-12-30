import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import type { ProgramError } from "./idl.ts";
import { InstructionCard } from "./InstructionCard.tsx";
import type { Part } from "./programOutline.ts";
import { TypeCard } from "./TypeCard.tsx";

const ERRORS_HEAD = tableRow("Code", "Name", "Message");

function errorRow({ code, name, message }: ProgramError) {
  return tableRow(<code>{code}</code>, <CellCode name={name} />, message);
}

function PartBody({ part }: ProgramPartProps) {
  switch (part.kind) {
    case "instructions":
      return part.instructions.map((instruction) => (
        <InstructionCard key={instruction.id} instruction={instruction} />
      ));
    case "types":
      return part.types.map((type) => <TypeCard key={type.id} type={type} />);
    case "errors":
      return <DocsTable head={ERRORS_HEAD} rows={part.errors.map(errorRow)} />;
  }
}

type ProgramPartProps = {
  readonly part: Part;
};

export function ProgramPart({ part }: ProgramPartProps) {
  return (
    <>
      <Heading section={part.section} />
      <PartBody part={part} />
    </>
  );
}
