import type { Posted } from "./chatServer.ts";

const NOT_TAKEN = "The terminal didn't take that message. Send it again.";
const UNREACHABLE = "The terminal can't be reached. Check your connection and send it again.";

export type Tried = {
  readonly hadPass: boolean;
  readonly wasInChat: boolean;
  readonly isAgain: boolean;
};

export type Refusal =
  | { readonly kind: "sign-in-again" }
  | { readonly kind: "start-again" }
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly shouldCheck: boolean;
      readonly holdsNone: boolean;
      readonly isClosed: boolean;
    };

type NotSent = Exclude<Posted, { readonly kind: "sent" }>;

function failure(posted: NotSent): Refusal {
  const refused = posted.kind === "refused" ? posted : null;
  const error = refused?.error;
  return {
    kind: "failed",
    message: refused ? refused.message || NOT_TAKEN : UNREACHABLE,
    shouldCheck: error === "stopped" || error === "model",
    holdsNone: error === "none",
    isClosed: refused?.status === 404 && error === "closed",
  };
}

export function afterRefusal(posted: NotSent, { hadPass, wasInChat, isAgain }: Tried): Refusal {
  const error = posted.kind === "refused" ? posted.error : "";
  if (!isAgain && error === "pass" && hadPass) return { kind: "sign-in-again" };
  if (!isAgain && error === "gone" && wasInChat) return { kind: "start-again" };
  return failure(posted);
}
