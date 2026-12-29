import { Heading } from "../frame/Heading.tsx";
import { DocText } from "./DocText.tsx";
import { InlineCode } from "./InlineCode.tsx";
import type { ProgramOutline } from "./programOutline.ts";
import { ProgramPart } from "./ProgramPart.tsx";

type ProgramSectionProps = {
  readonly outline: ProgramOutline;
};

export function ProgramSection({ outline: { program, section, parts } }: ProgramSectionProps) {
  const { blurb, devnet, behind, idl } = program;
  return (
    <>
      <Heading section={section} />
      <p>
        <DocText text={blurb} Code={InlineCode} />
      </p>
      <p className="kv">
        <span>
          {devnet ? "Program ID (on devnet)" : "Program ID (local validator only, not deployed)"}
        </span>
        <code>{idl.address}</code>
      </p>
      {behind && (
        <p>
          <DocText text={behind} Code={InlineCode} />
        </p>
      )}
      {parts.map((part) => (
        <ProgramPart key={part.section.id} part={part} />
      ))}
    </>
  );
}
