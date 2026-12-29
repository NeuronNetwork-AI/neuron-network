import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { FeedEvent } from "./events.ts";
import { parseFeedEvent } from "./parseEvent.ts";

const RECORDING_PATH = "/story/recorded.json";
const RECORDING_TIMEOUT_MS = 20_000;

export type RecordedEvent = {
  readonly at: number;
  readonly event: FeedEvent;
};

export type Recording = {
  readonly day: string;
  readonly events: readonly RecordedEvent[];
};

function recordedEvent(value: unknown): RecordedEvent[] {
  const event = parseFeedEvent(value);
  if (!event || !isRecord(value)) return [];
  return isCount(value["t"]) ? [{ at: value["t"], event }] : [];
}

export function parseRecording(value: unknown): Recording | null {
  if (!isRecord(value) || !Array.isArray(value["events"])) return null;
  const { recorded, events } = value;
  const date = new Date(isText(recorded) ? recorded : Number.NaN);
  if (Number.isNaN(date.getTime())) return null;
  return { day: date.toISOString().slice(0, 10), events: events.flatMap(recordedEvent) };
}

export async function loadRecording(): Promise<Recording | null> {
  const signal = "timeout" in AbortSignal ? AbortSignal.timeout(RECORDING_TIMEOUT_MS) : null;
  try {
    const response = await fetch(RECORDING_PATH, { cache: "no-cache", signal });
    return parseRecording(await response.json());
  } catch {
    return null;
  }
}
