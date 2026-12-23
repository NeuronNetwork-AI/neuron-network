import type { Page } from "playwright-core";

export type Answer = {
  readonly status: number;
  readonly body: unknown;
};

export type Scenario = {
  readonly name: string;
  readonly path: string;
  readonly drawsWithoutGpu?: boolean;
  readonly answers: Readonly<Record<string, Answer>>;
  readonly storage?: Readonly<Record<string, string>>;
  readonly prepare?: (page: Page) => Promise<void>;
  readonly act?: (page: Page) => Promise<void>;
};
