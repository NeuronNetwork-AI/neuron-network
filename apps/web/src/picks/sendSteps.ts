import { toBase64 } from "../wallet/base64.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { parsePrepare, parseSubmit } from "./answers.ts";
import type { Counts, Refused } from "./answers.ts";
import { dropMarks } from "./keptMarks.ts";
import type { PicksDesk } from "./PicksDesk.ts";
import { NOT_TAKEN, postPicks } from "./picksServer.ts";
import type { Dealt } from "./picksState.ts";
import { settleStart } from "./startSteps.ts";

const TIMED_OUT = "Those lines have timed out. Start again with ten new ones.";
const APPROVE =
  "Approve the message in your wallet. It lists your ten picks, and signing it is free.";
const UNSIGNED = "Nothing was sent, because the wallet didn't sign your picks.";

type Sending = {
  readonly desk: PicksDesk;
  readonly me: ConnectedWallet;
  readonly dealt: Dealt;
};

function tell(desk: PicksDesk, text: string): void {
  desk.change({ reviewNote: { kind: "told", text } });
}

function turnedDown({ desk, dealt }: Sending, { isTimedOut, message }: Refused): void {
  if (!isTimedOut) return tell(desk, message ?? NOT_TAKEN);
  dropMarks(dealt.sheet);
  desk.show("start", { dealt: null, busy: null });
  settleStart(desk, message ?? TIMED_OUT);
}

function thank({ desk, me, dealt }: Sending, counts: Counts | null): void {
  dropMarks(dealt.sheet);
  const opening = { kind: "open", counts } as const;
  const done = { signedBy: me.address, doneNote: { kind: "none" } } as const;
  desk.show("done", { ...done, opening, dealt: null });
}

async function signatureOf({ desk, me }: Sending, message: string): Promise<string | null> {
  tell(desk, APPROVE);
  try {
    return toBase64(await me.sign(new TextEncoder().encode(message)));
  } catch {
    tell(desk, UNSIGNED);
    return null;
  }
}

async function signAndSend(sending: Sending): Promise<void> {
  const { desk, me, dealt } = sending;
  const picks = { wallet: me.address, sheet: dealt.sheet.id, picks: dealt.marks };
  const first = parsePrepare(await postPicks(desk.server, picks));
  if (first.kind === "refused") return turnedDown(sending, first);
  const { message } = first;
  const signature = await signatureOf(sending, message);
  if (signature === null) return;
  const second = parseSubmit(await postPicks(desk.server, { message, signature }));
  if (second.kind === "refused") return turnedDown(sending, second);
  thank(sending, second.counts);
}

export async function sendPicks(desk: PicksDesk): Promise<void> {
  const { busy, me, dealt } = desk.state();
  if (busy || !me || !dealt) return;
  desk.change({ busy: "sending" });
  try {
    await signAndSend({ desk, me, dealt });
  } finally {
    desk.change({ busy: null });
  }
}
