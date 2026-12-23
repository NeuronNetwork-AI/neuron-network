import { useEffect } from "react";
import type { RefObject } from "react";
import { SiteFrame } from "../page/SiteFrame.tsx";
import { useExplorerSession } from "./session/useExplorerSession.ts";
import { EndpointPanel } from "./shell/EndpointPanel.tsx";
import { Fallback } from "./shell/Fallback.tsx";
import { Glossary } from "./shell/Glossary.tsx";
import { ScreenView } from "./shell/ScreenView.tsx";
import { SearchForm } from "./shell/SearchForm.tsx";
import { Toolbar } from "./shell/Toolbar.tsx";
import "./styles/index.css";

function useHeadingFocus(view: RefObject<HTMLDivElement | null>, request: number): void {
  useEffect(() => {
    if (request === 0) return;
    const heading = view.current?.querySelector("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [view, request]);
}

export function ExplorerPage() {
  const { snapshot, actions, view } = useExplorerSession();
  const { network, connection, panelOpen, facts, screen } = snapshot;
  useHeadingFocus(view, snapshot.focusRequest);
  return (
    <SiteFrame menuPage="explorer" section="Explorer">
      <Toolbar network={network} connection={connection} panelOpen={panelOpen} actions={actions} />
      <EndpointPanel network={network} isOpen={panelOpen} actions={actions} />
      <main className="wrap explorer__main" id="main" tabIndex={-1}>
        <SearchForm actions={actions} />
        <Fallback network={network} actions={actions} />
        <div data-view ref={view}>
          <ScreenView screen={screen} actions={actions} />
        </div>
        <Glossary network={network} facts={facts} actions={actions} />
        <p className="fine ex-note">
          Solana devnet, or any other network you pick, is read straight from its RPC. Allowance,
          receipt, settlement and bridge accounts are decoded from the programs&apos; IDLs.
        </p>
      </main>
    </SiteFrame>
  );
}
