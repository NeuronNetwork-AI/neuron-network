import type { Fetch } from "../outside.ts";

type Answer = { ok: boolean; status?: number; json?: () => Promise<unknown> };

export const fakeFetch = (answer: (url: string, init: { body: string }) => Promise<Answer>): Fetch => answer as unknown as Fetch;
