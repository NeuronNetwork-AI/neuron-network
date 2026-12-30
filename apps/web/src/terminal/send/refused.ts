import { added } from "../conversation/conversation.ts";
import type { Desk } from "../desk/Desk.ts";
import { converse, noteText } from "../desk/speak.ts";
import { renderWallet } from "../holder/passes.ts";
import { PASS_KEY } from "../memory/keys.ts";
import { openModel } from "../models/choice.ts";
import { check, setOpen } from "../desk/opening.ts";
import { afterRefusal } from "./afterPost.ts";
import type { Posted } from "./chatServer.ts";
import type { Attempt } from "./attempt.ts";

function pointToOpenModel(desk: Desk): void {
  const free = openModel(desk.state().models);
  if (!free) return;
  noteText(desk, `To talk to a model open to everyone, choose ${free.name} in the model list.`);
}

export function refused(
  desk: Desk,
  { pass, isAgain }: Attempt,
  posted: Exclude<Posted, { readonly kind: "sent" }>,
): "sign-in-again" | "start-again" | "failed" {
  const wasInChat = Boolean(desk.state().conversation.chat);
  const refusal = afterRefusal(posted, { hadPass: pass !== null, wasInChat, isAgain });
  if (refusal.kind !== "failed") return refusal.kind;
  if (refusal.shouldCheck) void check(desk);
  converse(desk, (current) => added(current, { kind: "error", text: refusal.message }));
  if (refusal.holdsNone) {
    desk.tab.remove(PASS_KEY);
    renderWallet(desk);
    pointToOpenModel(desk);
  }
  if (refusal.isClosed) setOpen(desk, false, "closed");
  return "failed";
}
