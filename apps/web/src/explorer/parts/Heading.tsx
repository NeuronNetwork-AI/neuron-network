import type { ReactNode } from "react";
import { CopyButton } from "../../chrome/CopyButton.tsx";
import { useAround } from "./surroundings.ts";

function Crumbs({ here }: { readonly here: string }) {
  const { from } = useAround();
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <a href="#/">{from}</a>
      <span aria-hidden="true">›</span>
      <span aria-current="page">{here}</span>
    </nav>
  );
}

export function IdLine({ id, copyable = true }: { id: string; copyable?: boolean }) {
  return (
    <p className="ex-id">
      <span className="mono">{id}</span>
      {copyable && <CopyButton text={id} />}
    </p>
  );
}

export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <>
      <Crumbs here={title} />
      <div className="ex-title">
        <h1>{title}</h1>
        {children}
      </div>
    </>
  );
}
