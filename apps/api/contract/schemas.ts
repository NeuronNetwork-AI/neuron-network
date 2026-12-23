import { z } from "zod";
import type { ZodType } from "zod";

export const Refusal = z.object({
  error: z.string().meta({ description: "A short code for the page" }),
  message: z.string().meta({ description: "What to tell the reader" }),
  retryIn: z.number().optional().meta({ description: "Seconds until it is worth trying again" }),
});

export type Refusal = z.infer<typeof Refusal>;

export function documented(shape: ZodType) {
  const { $schema: _version, ...described } = z.toJSONSchema(shape, { io: "input" });
  return z.record(z.string(), z.unknown()).meta(described);
}

export function logOf(name: string) {
  return {
    querystring: z.object({ from: z.unknown().optional().meta({ type: "string", description: `The byte to start at, as X-${name}-Next gave it` }) }),
    response: {
      200: {
        description: `Whole lines, one JSON object each. X-${name}-Next is where the next read starts, and X-${name}-Size is the log's length`,
        content: { "application/x-ndjson": { schema: z.string() } },
      },
      404: Refusal,
      416: Refusal,
      429: Refusal,
    },
  };
}
