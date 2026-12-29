import type { Section } from "../frame/section.ts";
import type { Instruction, ProgramError, TypeDefinition } from "./idl.ts";
import type { Program } from "./programs.ts";

export type AnchoredInstruction = Instruction & { readonly id: string };
export type AnchoredType = TypeDefinition & { readonly id: string };

export type Part = { readonly section: Section } & (
  | { readonly kind: "instructions"; readonly instructions: readonly AnchoredInstruction[] }
  | { readonly kind: "types"; readonly types: readonly AnchoredType[] }
  | { readonly kind: "errors"; readonly errors: readonly ProgramError[] }
);

export type ProgramOutline = {
  readonly program: Program;
  readonly section: Section;
  readonly parts: readonly Part[];
};

function slugOf(...names: readonly string[]): string {
  return names
    .join("-")
    .replace(/[^a-z0-9-]/gi, "-")
    .toLowerCase();
}

function partSection(programId: string, title: string): Section {
  return { id: slugOf(programId, title), title, level: 3 };
}

function instructionsPart(programId: string, { idl }: Program): Part {
  const instructions = idl.instructions.map((instruction) => ({
    ...instruction,
    id: slugOf(programId, instruction.name),
  }));
  return { kind: "instructions", section: partSection(programId, "Instructions"), instructions };
}

function typesParts(programId: string, title: string, types: readonly TypeDefinition[]): Part[] {
  if (types.length === 0) return [];
  const anchored = types.map((type) => ({ ...type, id: slugOf(programId, "type", type.name) }));
  return [{ kind: "types", section: partSection(programId, title), types: anchored }];
}

function errorsParts(programId: string, errors: readonly ProgramError[]): Part[] {
  if (errors.length === 0) return [];
  return [{ kind: "errors", section: partSection(programId, "Errors"), errors }];
}

function partsOf(programId: string, program: Program): Part[] {
  const { types, accountNames, eventNames, errors } = program.idl;
  const accounts = types.filter(({ name }) => accountNames.includes(name));
  const events = types.filter(({ name }) => eventNames.includes(name));
  const others = types.filter((type) => !accounts.includes(type) && !events.includes(type));
  return [
    instructionsPart(programId, program),
    ...typesParts(programId, "Accounts", accounts),
    ...typesParts(programId, "Types", others),
    ...typesParts(programId, "Events", events),
    ...errorsParts(programId, errors),
  ];
}

export function outlineOf(program: Program): ProgramOutline {
  const section: Section = { id: slugOf(program.title), title: program.title, level: 2 };
  return { program, section, parts: partsOf(section.id, program) };
}

export function sectionsOf(outlines: readonly ProgramOutline[]): Section[] {
  return outlines.flatMap(({ section, parts }) => [section, ...parts.map((part) => part.section)]);
}
