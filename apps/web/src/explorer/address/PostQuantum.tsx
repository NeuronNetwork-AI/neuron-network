import { FieldList } from "../parts/FieldList.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { postQuantumFields } from "../words/absentSentence.ts";
import type { PostQuantumKey } from "../words/absentSentence.ts";

export function PostQuantum({ id, record }: { id: string; record: PostQuantumKey }) {
  return (
    <Section
      id={id}
      title="Post-quantum key"
      desc="A second key for this address, of a kind built to hold up against quantum computers."
    >
      <Panel>
        <FieldList fields={postQuantumFields(record)} />
      </Panel>
    </Section>
  );
}
