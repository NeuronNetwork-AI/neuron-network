import { plural } from "./words.ts";

const SHARED_PAGE = "https://neuronnetwork.dev/go/x/checkup/";

function shareLink(fakeCount: number): string {
  const found = fakeCount
    ? `found ${plural(fakeCount, "fake address", "fake addresses")} made to look like ones I pay`
    : "found no fake addresses";
  const text = `I checked my Solana wallet for address poisoning and ${found}.`;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(SHARED_PAGE)}`;
}

type EndRowProps = {
  readonly fakeCount: number;
  readonly onAgain: () => void;
};

export function EndRow({ fakeCount, onAgain }: EndRowProps) {
  return (
    <div className="cu__end">
      <button type="button" className="btn btn--secondary btn--small" onClick={onAgain}>
        Check another address
      </button>
      <a
        className="btn btn--secondary btn--small"
        href={shareLink(fakeCount)}
        target="_blank"
        rel="noopener"
      >
        Share on X
      </a>
    </div>
  );
}
