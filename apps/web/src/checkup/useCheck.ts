import { useRef, useState } from "react";
import type { RefObject } from "react";
import { useServices } from "../page/services.ts";
import { isAddress } from "./base58.ts";
import { scanAddress } from "./checkupServer.ts";
import type { Report } from "./report.ts";

const SLOW_AFTER_MS = 10_000;
const PASTE_FIRST = "Paste a Solana address first.";
const NOT_AN_ADDRESS =
  "That isn't a Solana address. An address is 32 to 44 letters and numbers, with no 0, O, I or l.";
const READING = "Reading the last 500 transactions…";
const STILL_READING = "Still reading the last 500 transactions. A busy wallet takes longer.";

export type Status = {
  readonly text: string;
  readonly kind: "quiet" | "error" | "busy";
};

export type Shown = {
  readonly id: number;
  readonly report: Report;
};

export type Check = {
  readonly status: Status;
  readonly isBusy: boolean;
  readonly shown: Shown | null;
  readonly check: (typed: string) => Promise<void>;
};

const QUIET: Status = { text: "", kind: "quiet" };

const failed = (error: unknown): Status => ({
  text: error instanceof Error ? error.message : String(error),
  kind: "error",
});

function useScan() {
  const { server } = useServices();
  const [status, setStatus] = useState<Status>(QUIET);
  const [shown, setShown] = useState<Shown | null>(null);
  const scans = useRef(0);
  const read = async (address: string) => {
    setShown(null);
    setStatus({ text: READING, kind: "busy" });
    const slow = setTimeout(() => setStatus({ text: STILL_READING, kind: "busy" }), SLOW_AFTER_MS);
    try {
      const report = await scanAddress(server, address);
      setStatus(QUIET);
      setShown({ id: (scans.current += 1), report });
    } catch (error) {
      setStatus(failed(error));
    } finally {
      clearTimeout(slow);
    }
  };
  return { status, setStatus, shown, read };
}

export function useCheck(input: RefObject<HTMLInputElement | null>): Check {
  const { status, setStatus, shown, read } = useScan();
  const [isBusy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const refuse = (address: string) => {
    setStatus({ text: address ? NOT_AN_ADDRESS : PASTE_FIRST, kind: "error" });
    input.current?.focus();
  };

  const check = async (typed: string) => {
    if (inFlight.current) return;
    const address = typed.trim();
    if (!isAddress(address)) return refuse(address);
    inFlight.current = true;
    setBusy(true);
    await read(address);
    inFlight.current = false;
    setBusy(false);
  };

  return { status, isBusy, shown, check };
}
