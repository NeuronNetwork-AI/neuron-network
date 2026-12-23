import { z } from "zod";
import type { ZodType } from "zod";

export function refusal<const Code extends string>(codes: readonly [Code, ...Code[]]) {
  return z.strictObject({
    error: z.enum(codes).meta({ description: "What went wrong, for the page" }),
    message: z.string().meta({ description: "What to tell the reader" }),
    retryIn: z.number().optional().meta({ description: "Seconds until it is worth trying again" }),
  });
}

export const ServerFailed = refusal(["server"]);

function describedAs(shape: ZodType) {
  const { $schema: _version, ...described } = z.toJSONSchema(shape, { io: "input" });
  return described;
}

export const documented = (shape: ZodType) => z.record(z.string(), z.unknown()).meta(describedAs(shape));
export const documentedJson = (shape: ZodType) => z.unknown().meta(describedAs(shape));

export function logOf(name: string) {
  return {
    querystring: z.object({ from: z.unknown().optional().meta({ type: "string", description: `The byte to start at, as X-${name}-Next gave it` }) }),
    response: {
      200: {
        description: `Whole lines, one JSON object each. X-${name}-Next is where the next read starts, and X-${name}-Size is the log's length`,
        content: { "application/x-ndjson": { schema: z.string() } },
      },
      404: refusal(["none"]),
      416: refusal(["range"]),
      429: refusal(["rate"]),
      500: ServerFailed,
    },
  };
}
