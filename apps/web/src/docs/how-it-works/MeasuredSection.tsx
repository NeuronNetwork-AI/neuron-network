import { Scroller } from "../../page/Scroller.tsx";
import type { MeasuredRow } from "./measuredRow.ts";
import { MEASURED_ROWS } from "./measuredRows.ts";
import { SectionBlock } from "./SectionBlock.tsx";
import { MEASURED } from "./sections.ts";

function Row({ what, result, how, command, source }: MeasuredRow) {
  return (
    <tr>
      <td>{what}</td>
      <td className="num">{result}</td>
      <td>
        {how}
        {command && (
          <>
            <code>{command.name}</code>
            {command.after}
          </>
        )}
        <span className="src">{source}</span>
      </td>
    </tr>
  );
}

export function MeasuredSection() {
  return (
    <SectionBlock section={MEASURED}>
      <Scroller tag="div" className="table">
        <Scroller tag="table">
          <thead>
            <tr>
              <th>What</th>
              <th>Result</th>
              <th>How it was measured</th>
            </tr>
          </thead>
          <tbody>
            {MEASURED_ROWS.map((row) => (
              <Row key={row.what} {...row} />
            ))}
          </tbody>
        </Scroller>
      </Scroller>
    </SectionBlock>
  );
}
