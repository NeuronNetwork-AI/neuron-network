import type { FastifyError, FastifyReply } from "fastify";
import { documented, isTooLong, isUnreadable, logOf, typed } from "../../contract/index.ts";
import type { Feature } from "../../contract/index.ts";
import { clientOf, sendLog } from "../../http/index.ts";
import type { Allowed } from "../../http/index.ts";
import { ReportAnswers, ReportPosted } from "../schemas.ts";
import { OperatorError, REFUSALS } from "./refusals.ts";
import type { OpenReports } from "./open-reports.ts";

const REPORT_MAX_BYTES = 8192;
const REPORT_CALLS = 5;
const NOT_A_REPORT = REFUSALS.report.message;
const TOO_MANY_REPORTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." } as const;
export const NO_REPORTS = { error: "closed", message: "Nobody collects operators' reports here." } as const;

type ReportsParts = { allowed: Allowed; reports: Pick<OpenReports, "file" | "take"> | null; log: (line: string) => void };

const keepConnection = (reply: FastifyReply): FastifyReply => reply.header("connection", reply.raw.shouldKeepAlive ? "keep-alive" : "close");
const answerNothing = (reply: FastifyReply): FastifyReply => reply.code(500).send();

function refuseReport(error: FastifyError | OperatorError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return keepConnection(reply).code(413).send({ error: "size", message: NOT_A_REPORT });
  if (isUnreadable(error)) return keepConnection(reply).code(400).send({ error: "body", message: NOT_A_REPORT });
  if (error instanceof OperatorError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}

export function reportsRoutes({ allowed, reports, log }: ReportsParts): Feature {
  return async (app) => {
    typed(app).get("/feed/operators", { schema: { summary: "Operators' reports of the last 30 days, each day's once it is over. Older days are cut from the start, so a place in the log read on one day may not fit on the next: begin again at 0", ...logOf("Operators") } }, async ({ raw }, reply) => {
      sendLog(raw, reply.raw, { file: reports ? reports.file() : null, name: "Operators", none: "No operator has reported here.", allowed });
      reply.hijack();
    });

    typed(app).post("/feed/operators", {
      bodyLimit: REPORT_MAX_BYTES,
      schema: { summary: "An operator's signed report for a day", body: documented(ReportPosted), response: ReportAnswers },
      onRequest: async ({ raw }, reply) => {
        if (!reports) return reply.code(404).send(NO_REPORTS);
        return allowed(clientOf(raw), REPORT_CALLS) ? undefined : reply.code(429).send(TOO_MANY_REPORTS);
      },
      errorHandler: (error, _request, reply) => refuseReport(error, reply),
    }, async ({ body, raw }, reply) => {
      if (!reports) return reply.code(404).send(NO_REPORTS);
      try {
        return await reports.take(body, clientOf(raw));
      } catch (e) {
        if (e instanceof OperatorError) throw e;
        log(`operators: a report failed: ${e instanceof Error && e.stack ? e.stack : e}`);
        return answerNothing(reply);
      }
    });
  };
}
