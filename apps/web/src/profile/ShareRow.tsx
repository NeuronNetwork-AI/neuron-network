import { useCopyAnswer } from "../chrome/CopyButton.tsx";
import { useServices } from "../page/services.ts";
import { countVisit } from "../wallet/countVisit.ts";
import { shareLinks } from "../wallet/shareLinks.ts";
import type { CharacterShare } from "../wallet/shareLinks.ts";
import { useBrowserValue } from "./useBrowserValue.ts";

const COPY_ANSWER = {
  refused: "Couldn't copy",
  shownMs: 1_500,
  onCopied: () => countVisit("share"),
};

export function ShareRow({ share }: { readonly share: CharacterShare }) {
  const { server } = useServices();
  const origin = useBrowserValue(() => server.address || location.origin, "");
  const { answer, copy } = useCopyAnswer(COPY_ANSWER);
  const links = shareLinks(share, origin);
  if (!links) return null;
  return (
    <div className="visit__share">
      <a
        className="btn btn--secondary btn--small"
        href={links.postOnX}
        target="_blank"
        rel="noopener"
        onClick={() => countVisit("share")}
      >
        Share on X
      </a>
      <button type="button" className="link" onClick={() => copy(links.page)}>
        {answer ?? "Copy link"}
      </button>
    </div>
  );
}
