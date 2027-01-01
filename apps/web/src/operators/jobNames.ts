import type { Job } from "./operatorList.ts";

export type RowJob = Job | "both";

export const JOB_NAMES: Readonly<Record<RowJob, string>> = {
  writes: "Writes answers",
  checks: "Checks the chain",
  both: "Writes answers and checks the chain",
};
