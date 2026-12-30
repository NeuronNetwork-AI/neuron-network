import { STATUS_MEANINGS } from "./machineStatuses.ts";
import { OlderVersion } from "./OlderVersion.tsx";
import { shortKey } from "./wording.ts";
import type { Machine } from "./yourMachines.ts";

function MachineRow({ machine }: { readonly machine: Machine }) {
  return (
    <tr>
      <td data-label="Machine" title={machine.key}>
        {shortKey(machine.key)}
        <OlderVersion machine={machine} />
      </td>
      <td data-label="Status" title={STATUS_MEANINGS[machine.status]}>
        {machine.status}
      </td>
      <td data-label="Correct answers">{String(machine.written)}</td>
      <td data-label="Wrong answers">{String(machine.wrong)}</td>
    </tr>
  );
}

export function MachineTable({ machines }: { readonly machines: readonly Machine[] }) {
  return (
    <div className="rows" hidden={machines.length === 0}>
      <table className="rows__t">
        <thead>
          <tr>
            <th scope="col">Machine</th>
            <th scope="col">Status</th>
            <th scope="col" className="num">
              Correct
            </th>
            <th scope="col" className="num">
              Wrong
            </th>
          </tr>
        </thead>
        <tbody>
          {machines.map((machine) => (
            <MachineRow key={machine.key} machine={machine} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
