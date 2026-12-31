import type { WalletChoice } from "../wallet/wallet.ts";
import { parseDeal } from "./answers.ts";
import { recallMarks } from "./keptMarks.ts";
import { firstUnmarked, isAllMarked } from "./marks.ts";
import { showLine, showReview } from "./markSteps.ts";
import type { PicksDesk } from "./PicksDesk.ts";
import { NOT_TAKEN_TRY_AGAIN, postPicks } from "./picksServer.ts";
import type { Sheet } from "./sheet.ts";
import { noteAtStart, settleStart } from "./startSteps.ts";

type AskedFrom = "start" | "done";

function showWaiting(desk: PicksDesk, from: AskedFrom): void {
  desk.change({ busy: "dealing" });
  if (from === "start") return noteAtStart(desk, { kind: "getting" });
  desk.change({ doneNote: { kind: "getting" } });
}

function showNoLines(desk: PicksDesk, from: AskedFrom, text: string): void {
  desk.change({ dealt: null });
  if (from === "start") return settleStart(desk, text);
  desk.change({ doneNote: { kind: "told", text } });
}

function startReading(desk: PicksDesk, sheet: Sheet): void {
  const marks = recallMarks(sheet);
  const dealt = { sheet, marks, at: firstUnmarked(marks) };
  desk.change({ dealt });
  settleStart(desk);
  if (isAllMarked(marks)) return showReview(desk, dealt);
  showLine(desk, dealt);
}

export async function deal(desk: PicksDesk, from: AskedFrom): Promise<void> {
  const { busy, me } = desk.state();
  if (busy || !me) return;
  showWaiting(desk, from);
  const answer = parseDeal(await postPicks(desk.server, { wallet: me.address }));
  desk.change({ busy: null });
  if (answer.kind === "dealt") return startReading(desk, answer.sheet);
  showNoLines(desk, from, answer.message ?? NOT_TAKEN_TRY_AGAIN);
}

export async function connectWallet(desk: PicksDesk, choice: WalletChoice): Promise<void> {
  const me = await desk.wallet.connect(choice).catch(() => null);
  desk.change({ me });
  if (!me) return settleStart(desk, "The wallet didn't connect. Nothing was shared.");
  await deal(desk, "start");
}

export function pressStart(desk: PicksDesk): void {
  if (desk.state().me) return void deal(desk, "start");
  const choices = desk.wallet.choices();
  const [only, another] = choices;
  if (!only) return noteAtStart(desk, { kind: "no-wallet" });
  if (!another) return void connectWallet(desk, only);
  desk.change({ start: { ...desk.state().start, note: { kind: "choose" }, choices } });
}
