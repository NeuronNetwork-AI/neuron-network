import type { Model } from "../models/model.ts";

export type Attempt = {
  readonly text: string;
  readonly to: Model | null;
  readonly pass: string | null;
  readonly key: number;
  readonly isAgain: boolean;
};
