import { canMoveWords, heldWords } from "./delegateWords.ts";
import type { Delegate, TokenNames } from "./report.ts";
import { tokenName } from "./words.ts";

type ApprovalRowProps = {
  readonly delegate: Delegate;
  readonly tokens: TokenNames;
  readonly isRemoved: boolean;
  readonly isTicked: boolean;
  readonly onTick: (isTicked: boolean) => void;
};

export function ApprovalRow(props: ApprovalRowProps) {
  const { delegate, tokens, isRemoved, isTicked, onTick } = props;
  const name = tokenName(delegate.mint, tokens);
  return (
    <li
      className={isRemoved ? "cu__perm is-done" : "cu__perm"}
      title={`Token account ${delegate.account}\nAllowed to ${delegate.delegate}`}
    >
      <label className="cu__check">
        <input
          type="checkbox"
          checked={isTicked}
          disabled={isRemoved}
          onChange={(event) => onTick(event.target.checked)}
        />
        <span className="sr-only">{`Remove the permission on ${name}`}</span>
      </label>
      <div>
        <p className="cu__perm-h">
          <b>{name}</b>
          {canMoveWords(delegate)}
        </p>
        <p className="cu__meta">
          {heldWords(delegate, tokens, isRemoved)}
          {isRemoved && <span className="cu__done"> Removed.</span>}
        </p>
      </div>
    </li>
  );
}
