import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { documented, isTooLong, isUnreadable, logOf, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { OpenProfiles } from "./profiles-log.ts";
import { ProfileError } from "./profiles.ts";
import { LatestVisit, OneVisit, PageAnswers, PictureAnswers, PostAnswers, ProfileAnswers, ProfilePosted, SHARED_PAGE, SHARED_PICTURE, WalletAddress, WalletAsked } from "./schemas.ts";

const POST_CALLS = 2;
const PROFILE_CALLS = 1;
const PAGE_CALLS = 1;
const PICTURE_CALLS = 2;
const CLOSED = { error: "closed", message: "The story isn't taking characters right now." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" } as const;
const TOO_MANY_POSTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." } as const;
const NOT_A_PROFILE = "That isn't a profile this page made. Send it again.";
const NOT_A_WALLET = { error: "wallet", message: "That isn't a Solana wallet address." } as const;
const NO_PROFILE = { none: true, message: "That wallet has no profile here yet." } as const;

export type ProfileParts = { allowed: Allowed; file: string | null; site: string; profiles: Pick<OpenProfiles, "prepare" | "submit" | "get" | "page" | "card"> | null };

const pathOf = ({ raw }: FastifyRequest): string => (raw.url ?? "").split("?")[0] ?? "";
const walletAsked = ({ raw }: FastifyRequest): string => new URLSearchParams((raw.url ?? "").split("?")[1] ?? "").get("wallet") ?? "";

function refuse(error: FastifyError | ProfileError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return reply.code(413).send({ error: "size", message: NOT_A_PROFILE });
  if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: NOT_A_PROFILE });
  if (error instanceof ProfileError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}

function sendNothing(reply: FastifyReply, status: number, headers: Record<string, string> = {}): void {
  reply.hijack();
  reply.raw.writeHead(status, headers).end();
}

function closedRoutes(site: string): Feature {
  return async (app) => {
    const closed = async (_request: FastifyRequest, reply: FastifyReply) => reply.code(404).send(CLOSED);
    app.route({ method: ["GET", "POST"], url: "/feed/profile", schema: { hide: true }, onRequest: closed, handler: closed });
    const toTheStory = async (request: FastifyRequest, reply: FastifyReply) => {
      if (!SHARED_PAGE.test(pathOf(request))) return sendNothing(reply, 404);
      return sendNothing(reply, 302, { Location: `${site}/story/`, "Cache-Control": "no-store" });
    };
    app.get("/feed/share/:wallet", { schema: { hide: true } }, toTheStory);
    app.get("/feed/share/:wallet/:n", { schema: { hide: true } }, toTheStory);
  };
}

export function profileRoutes({ allowed, file, site, profiles }: ProfileParts): Feature {
  const costs = (calls: number) => async (request: FastifyRequest, reply: FastifyReply) => (allowed(clientOf(request.raw), calls) ? undefined : reply.code(429).send(TOO_MANY));
  const onlyAt = (address: RegExp) => async (request: FastifyRequest, reply: FastifyReply) => (address.test(pathOf(request)) ? undefined : sendNothing(reply, 404));

  return async (app) => {
    typed(app).get("/feed/profiles", { schema: { summary: "The log of signed profiles, and of what their characters said", ...logOf("Profiles") } }, async (request, reply) => {
      sendLog(request.raw, reply.raw, { file, name: "Profiles", none: "No profiles have been made here.", allowed });
      reply.hijack();
    });

    if (!profiles) return closedRoutes(site)(app, {});

    typed(app).get("/feed/profile", {
      schema: { summary: "A wallet's profile", querystring: documented(WalletAsked), response: ProfileAnswers },
      onRequest: [async (request, reply) => (WalletAddress.safeParse(walletAsked(request)).success ? undefined : reply.code(400).send(NOT_A_WALLET)), costs(PROFILE_CALLS)],
    }, async (request) => profiles.get(walletAsked(request)) ?? NO_PROFILE);

    typed(app).post("/feed/profile", {
      schema: { summary: "A reader's profile, in two steps", body: documented(ProfilePosted), response: PostAnswers },
      onRequest: async (request, reply) => (allowed(clientOf(request.raw), POST_CALLS) ? undefined : reply.code(429).send(TOO_MANY_POSTS)),
      errorHandler: (error, _request, reply) => refuse(error, reply),
    }, async ({ body, raw }) => (body["signature"] !== undefined ? profiles.submit(body, clientOf(raw)) : profiles.prepare(body, clientOf(raw))));

    const sendPage = (reply: FastifyReply, wallet: string, n: number | null): void => {
      const page = profiles.page(wallet, n);
      reply.hijack();
      reply.raw.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" }).end(page);
    };
    const onPage = [onlyAt(SHARED_PAGE), costs(PAGE_CALLS)];
    typed(app).get("/feed/share/:wallet", { schema: { summary: "The page that shares a wallet's latest visit", params: LatestVisit, response: PageAnswers }, onRequest: onPage }, async ({ params }, reply) => sendPage(reply, params.wallet, null));
    typed(app).get("/feed/share/:wallet/:n", { schema: { summary: "The page that shares one visit", params: OneVisit, response: PageAnswers }, onRequest: onPage }, async ({ params }, reply) => sendPage(reply, params.wallet, Number(params.n)));

    typed(app).get("/feed/card/:wallet/:n.png", {
      schema: { summary: "The picture of one visit", params: OneVisit, response: PictureAnswers },
      onRequest: [onlyAt(SHARED_PICTURE), costs(PICTURE_CALLS)],
    }, async ({ params }, reply) => {
      const png = await profiles.card(params.wallet, Number(params.n));
      if (!png) return sendNothing(reply, 404, { "Cache-Control": "no-store" });
      reply.hijack();
      reply.raw.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "public, max-age=86400" }).end(png);
    });
  };
}
