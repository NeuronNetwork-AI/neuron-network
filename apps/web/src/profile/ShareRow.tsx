import { useServices } from "../page/services.ts";
import { countVisit } from "../wallet/countVisit.ts";
import { shareLinks } from "../wallet/shareLinks.ts";
import type { CharacterShare } from "../wallet/shareLinks.ts";
import { useBrowserValue } from "./useBrowserValue.ts";
import { useCopied } from "./useCopied.ts";

export function ShareRow({ share }: { readonly share: CharacterShare }) {
  const { server } = useServices();
  const origin = useBrowserValue(() => server.address || location.origin, "");
  const { isCopied, copy } = useCopied(() => countVisit("share"));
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
        {isCopied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
