import type { Described } from "../words/describeLane.ts";
import { Words } from "./Words.tsx";

export function Status({ failure }: { readonly failure: string | undefined }) {
  if (!failure) return <span className="pill pill--ok">Success</span>;
  return (
    <span className="pill pill--bad" title={failure}>
      Failed
    </span>
  );
}

export function WhatItDid({ described, failed }: { described: Described; failed: boolean }) {
  return (
    <>
      <span className={`pill pill--${described.tone} kind`}>{described.kind}</span>
      {failed && (
        <>
          <span className="pill pill--bad">Failed</span>{" "}
        </>
      )}
      <Words parts={described.parts} />
    </>
  );
}
