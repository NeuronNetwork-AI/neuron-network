import { Scroller } from "../../page/Scroller.tsx";
import { CellCode } from "../frame/CellCode.tsx";
import { Heading } from "../frame/Heading.tsx";
import { Status } from "../frame/Status.tsx";
import { COMPONENTS } from "./components.ts";
import type { Component } from "./components.ts";
import { STATUS } from "./sections.ts";

function ComponentName({ name, isCode, href }: Component) {
  const shown = isCode ? <CellCode name={name} /> : name;
  return href ? <a href={href}>{shown}</a> : shown;
}

function ComponentRow({ component }: { readonly component: Component }) {
  return (
    <tr>
      <td>
        <ComponentName {...component} />
      </td>
      <td>{component.does}</td>
      <td>
        <Status kind={component.kind}>{component.status}</Status>
      </td>
    </tr>
  );
}

export function StatusTable() {
  return (
    <>
      <Heading section={STATUS} />
      <p>
        &quot;Built&quot; means built and tested, with its code in the repository.
        &quot;Coming&quot; and &quot;On the roadmap&quot; are the steps after it.
      </p>
      <Scroller tag="table" className="table--status">
        <thead>
          <tr>
            <th>Component</th>
            <th>What it does</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {COMPONENTS.map((component) => (
            <ComponentRow key={component.name} component={component} />
          ))}
        </tbody>
      </Scroller>
    </>
  );
}
