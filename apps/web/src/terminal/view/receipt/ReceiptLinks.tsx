import { useCopyAnswer } from "../../../chrome/CopyButton.tsx";
import { EXPLORER } from "../explorer.tsx";
import { Icon } from "../Icon.tsx";

const COPY_ANSWER = { refused: "Select it in the Explorer", shownMs: 1_500 };

export function ReceiptLinks({ place }: { readonly place: string }) {
  const { answer, copy } = useCopyAnswer(COPY_ANSWER);
  const address = `${EXPLORER}${place}`;
  return (
    <div className="receipt__acts">
      <a className="btn btn--secondary btn--small" href={address} target="_blank" rel="noopener">
        Open in Explorer
        <Icon name="out" />
      </a>
      <button
        className="btn btn--secondary btn--small"
        type="button"
        onClick={() => copy(new URL(address, location.href).href)}
      >
        <Icon name="link" />
        {answer ?? "Copy link"}
      </button>
    </div>
  );
}
