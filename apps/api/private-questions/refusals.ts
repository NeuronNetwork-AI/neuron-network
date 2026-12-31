export const REFUSALS = {
  closed: { status: 404, message: "Private questions aren't open here." },
  rate: { status: 429, message: "Too many requests; try again in a few seconds" },
  size: { status: 413, message: "That is longer than this address takes." },
  body: { status: 400, message: "That isn't what this address takes." },
  token: { status: 401, message: "That token was used, or is too old. Get new ones." },
  price: { status: 402, message: "A question of this size costs another number of tokens." },
  "way-in": { status: 401, message: "This was locked with a key that isn't in use here. Get the new one." },
  box: { status: 404, message: "Nothing is kept here for that question. Ask it again." },
  group: { status: 400, message: "That question is locked for a machine this site doesn't know. Reload the page and ask again." },
  asked: { status: 409, message: "That question is already being answered." },
  full: { status: 503, message: "Too many private questions are waiting right now. Try again in a minute." },
  "not-listed": { status: 403, message: "This machine isn't one that answers private questions here." },
  "not-signed": { status: 403, message: "That isn't signed by the machine it names, for this site and this minute." },
  resting: { status: 403, message: "This machine was late with an answer. It can join again in a minute." },
  "needs-a-test": { status: 403, message: "This machine got a question with a known answer wrong. It can join again in an hour, and is tested again before it gets a question." },
  pass: { status: 401, message: "This pass isn't in use any more. Join again." },
  turn: { status: 409, message: "That turn is over. Join again." },
} as const;

export type RefusalCode = keyof typeof REFUSALS;

export class PrivateRefusal extends Error {
  readonly code: RefusalCode;
  readonly status: (typeof REFUSALS)[RefusalCode]["status"];

  constructor(code: RefusalCode) {
    super(REFUSALS[code].message);
    this.code = code;
    this.status = REFUSALS[code].status;
  }
}
