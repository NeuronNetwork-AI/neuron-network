import type { Field } from "../decode/value.ts";
import { shownFields } from "../words/shownValue.ts";
import { useAround } from "./surroundings.ts";
import { Pairs } from "./Value.tsx";

export function FieldList({
  fields,
  decimals,
}: {
  fields: readonly Field[];
  decimals?: number | undefined;
}) {
  const { directory } = useAround();
  return (
    <dl className="kvs">
      <Pairs entries={shownFields(fields, { directory, decimals })} />
    </dl>
  );
}
