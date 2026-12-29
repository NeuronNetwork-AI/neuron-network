import type { Job } from "./operatorList.ts";

export const JOB_NAMES: Readonly<Record<Job, string>> = {
  writes: "Writes answers",
  checks: "Checks the chain",
};
