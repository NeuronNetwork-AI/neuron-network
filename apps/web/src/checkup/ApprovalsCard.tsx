import { ApprovalRow } from "./ApprovalRow.tsx";
import { transactionsFor } from "./revoke.ts";
import { ToldText } from "./ToldText.tsx";
import { useApprovalsChoice } from "./useApprovalsChoice.ts";
import type { ApprovalsGiven } from "./useApprovalsChoice.ts";
import { plural } from "./words.ts";

const OPEN_TITLE = "Someone else can move your tokens";
const OPEN_WHY =
  "You gave these permissions when you signed something on a site or in an app. Some apps need one while you use them. A drainer asks for one and uses it later. If you don't know why one is there, remove it.";
const CLOSED_TITLE = "Permissions removed";
const CLOSED_WHY = "Nobody else can move these tokens now. They stayed where they were.";

function noteFor(count: number): string {
  if (!count) return "";
  const transactions = transactionsFor(count);
  if (transactions > 1) {
    return `${transactions} transactions your wallet signs. They remove these permissions and nothing else. They move no tokens or SOL, and the fee is about 0.000005 SOL each.`;
  }
  const which = count === 1 ? "this permission" : "these permissions";
  return `One transaction your wallet signs. It removes ${which} and nothing else. It moves no tokens or SOL, and the fee is about 0.000005 SOL.`;
}

type FixProps = {
  readonly count: number;
  readonly isSending: boolean;
  readonly onRemove: () => void;
};

function Fix({ count, isSending, onRemove }: FixProps) {
  return (
    <div className="cu__fix">
      <button
        type="button"
        className="btn btn--primary"
        disabled={isSending || !count}
        onClick={onRemove}
      >
        {count
          ? `Remove ${plural(count, "permission", "permissions")}`
          : "Pick a permission to remove"}
      </button>
      <p className="cu__fixnote">{noteFor(count)}</p>
    </div>
  );
}

export function ApprovalsCard(given: ApprovalsGiven) {
  const { report, removed } = given;
  const { isTicked, count, isSending, told, tick, remove } = useApprovalsChoice(given);
  const isOpen = report.delegates.some(({ account }) => !removed.has(account));
  return (
    <section className={isOpen ? "card cu__card is-warn" : "card cu__card"}>
      <h2 className="cu__h">{isOpen ? OPEN_TITLE : CLOSED_TITLE}</h2>
      <p>{isOpen ? OPEN_WHY : CLOSED_WHY}</p>
      <ul className="cu__perms">
        {report.delegates.map((delegate, at) => (
          <ApprovalRow
            key={`${delegate.account} ${delegate.delegate}`}
            delegate={delegate}
            tokens={report.tokens}
            isRemoved={removed.has(delegate.account)}
            isTicked={isTicked[at] === true}
            onTick={(isOn) => tick(at, isOn)}
          />
        ))}
      </ul>
      {isOpen && <Fix count={count} isSending={isSending} onRemove={remove} />}
      <div className="cu__fixout" aria-live="polite">
        <ToldText told={told} />
      </div>
    </section>
  );
}
