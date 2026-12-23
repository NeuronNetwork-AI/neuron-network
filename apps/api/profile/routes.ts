import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf, postedObject, sendJson, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { OpenProfiles } from "./profiles-log.ts";
import { ProfileError } from "./profiles.ts";

type Answer = (req: IncomingMessage, res: ServerResponse, url: string) => unknown;
type Route = { method: string; path?: string; under?: string; answer: Answer };
export type ProfileParts = { allowed: Allowed; file: string | null; site: string; profiles: Pick<OpenProfiles, "prepare" | "submit" | "get" | "page" | "card"> | null };
export type ProfileRoutes = { takes: (method: string, url: string) => boolean; answer: Answer };

const CLOSED = { error: "closed", message: "The story isn't taking characters right now." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const TOO_MANY_POSTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." };
const NOT_A_PROFILE = "That isn't a profile this page made. Send it again.";
const NOT_A_WALLET = { error: "wallet", message: "That isn't a Solana wallet address." };
const NO_PROFILE = { none: true, message: "That wallet has no profile here yet." };

const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// A reader's character's visit, shared (see card.ts). /feed/share/<wallet>/<n> is the link:
// a page whose head a link preview reads, and which sends a person on to the profile; without
// <n> it is the wallet's latest visit. /feed/card/<wallet>/<n>.png is the picture of that visit.
const SHARED = /^\/feed\/share\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/(\d{1,12}))?$/;
const CARD = /^\/feed\/card\/([1-9A-HJ-NP-Za-km-z]{32,44})\/(\d{1,12})\.png$/;

const serves = ({ path, under }: Route, url: string): boolean => url === path || (under !== undefined && url.startsWith(under));
const orEmpty500 = (res: ServerResponse, answered: Promise<unknown>): Promise<unknown> => answered.catch(() => { if (!res.headersSent) res.writeHead(500).end(); });

export function profileRoutes({ allowed, file, site, profiles }: ProfileParts): ProfileRoutes {
  const profilesLog: Answer = (req, res) => sendLog(req, res, { file, name: "Profiles", none: "No profiles have been made here.", allowed });

  // A reader's profile, in two steps (see profiles.ts): { wallet, name, character, visit } gets
  // back the message to sign ({ sign }); { message, signature } saves the profile and, if it says
  // so, sends the character into the story. Limits are per wallet and per viewer; and since a
  // signature is checked for anything that looks like a profile, every post also counts as two
  // calls against the viewer's and everyone's allowance (`allowed`).
  const takeProfile = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!profiles) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY_POSTS);
    const posted = await postedObject(req);
    if ("status" in posted) return sendJson(res, posted.status, { error: posted.status === 413 ? "size" : "body", message: NOT_A_PROFILE });
    const { body } = posted;
    try {
      return sendJson(res, 200, body["signature"] !== undefined ? profiles.submit(body, clientOf(req)) : profiles.prepare(body, clientOf(req)));
    } catch (e) {
      if (!(e instanceof ProfileError)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  // A wallet's profile: its name, its character and where that is (in line, in the story
  // now, or neither), and what the wallet has done here. A wallet with none is an
  // ordinary answer (every reader's wallet is one at first), so it isn't a 404, which a
  // browser writes into its console as an error.
  const showProfile: Answer = (req, res) => {
    const wallet = new URLSearchParams((req.url || "").split("?")[1] || "").get("wallet") || "";
    if (!profiles) return sendJson(res, 404, CLOSED);
    if (!WALLET.test(wallet)) return sendJson(res, 400, NOT_A_WALLET);
    if (!allowed(clientOf(req), 1)) return sendJson(res, 429, TOO_MANY);
    return sendJson(res, 200, profiles.get(wallet) || NO_PROFILE);
  };

  const sharedVisit: Answer = (req, res, url) => {
    const [, wallet, n] = SHARED.exec(url) || [];
    if (!wallet) return res.writeHead(404).end();
    // With characters switched off there is no profile to send anyone to: the story itself.
    if (!profiles) return res.writeHead(302, { Location: `${site}/story/`, "Cache-Control": "no-store" }).end();
    if (!allowed(clientOf(req), 1)) return sendJson(res, 429, TOO_MANY);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" });
    return res.end(profiles.page(wallet, n === undefined ? null : Number(n)));
  };

  const visitCard = async (req: IncomingMessage, res: ServerResponse, url: string): Promise<unknown> => {
    const [, wallet, n] = CARD.exec(url) || [];
    if (!wallet || !profiles) return res.writeHead(404).end();
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    const png = await profiles.card(wallet, Number(n));
    if (!png) return res.writeHead(404, { "Cache-Control": "no-store" }).end();
    // A visit that is over doesn't change, so neither does its picture.
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "public, max-age=86400" });
    return res.end(png);
  };

  const routes: Route[] = [
    { method: "GET", path: "/feed/profiles", answer: profilesLog },
    { method: "POST", path: "/feed/profile", answer: (req, res) => orEmpty500(res, takeProfile(req, res)) },
    { method: "GET", path: "/feed/profile", answer: showProfile },
    { method: "GET", under: "/feed/share/", answer: sharedVisit },
    { method: "GET", under: "/feed/card/", answer: (req, res, url) => orEmpty500(res, visitCard(req, res, url)) },
  ];
  const find = (method: string | undefined, url: string): Route | undefined => routes.find((r) => r.method === method && serves(r, url));

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url)?.answer(req, res, url),
  };
}
