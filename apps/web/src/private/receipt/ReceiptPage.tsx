import { useRef, useState } from "react";
import { SiteFrame } from "../../page/SiteFrame.tsx";
import "../private.css";
import "./receipt.css";
import { checkFile } from "./checkFile.ts";
import type { Finding } from "./checkFile.ts";
import { FindingShown } from "./FindingShown.tsx";

function useFinding() {
  const [finding, setFinding] = useState<Finding | null>(null);
  const latest = useRef<File | null>(null);
  const check = async (file: File) => {
    latest.current = file;
    setFinding(null);
    const found = await checkFile(file);
    if (latest.current === file) setFinding(found);
  };
  return { finding, check };
}

export function ReceiptPage() {
  const { finding, check } = useFinding();
  return (
    <SiteFrame>
      <main className="page page--column private" id="main">
        <h1>Check a private answer</h1>
        <p className="lead">
          Somebody showed you a private answer? Choose the file they gave you. It is checked on your
          device and isn&apos;t sent anywhere.
        </p>
        <label className="receipt__file">
          The saved file
          <input
            type="file"
            accept=".json,application/json"
            onChange={({ target }) => {
              const file = target.files?.[0];
              if (file) void check(file);
            }}
          />
        </label>
        <section className="receipt__finding" aria-live="polite" aria-label="What was found">
          {finding && <FindingShown finding={finding} />}
        </section>
      </main>
    </SiteFrame>
  );
}
