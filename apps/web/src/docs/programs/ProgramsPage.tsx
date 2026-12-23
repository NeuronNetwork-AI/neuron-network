import { DocsFrame } from "../frame/DocsFrame.tsx";
import { outlineOf, sectionsOf } from "./programOutline.ts";
import { PROGRAMS } from "./programs.ts";
import { ProgramSection } from "./ProgramSection.tsx";
import { ProgramsIntro } from "./ProgramsIntro.tsx";
import { whereTheyRun } from "./whereTheyRun.ts";

const OUTLINES = PROGRAMS.map(outlineOf);
const SECTIONS = sectionsOf(OUTLINES);

export function ProgramsPage() {
  return (
    <DocsFrame path="/docs/programs.html" sections={SECTIONS}>
      <ProgramsIntro where={whereTheyRun(PROGRAMS)} />
      {OUTLINES.map((outline) => (
        <ProgramSection key={outline.section.id} outline={outline} />
      ))}
    </DocsFrame>
  );
}
