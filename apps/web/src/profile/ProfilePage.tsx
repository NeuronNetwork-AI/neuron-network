import { SiteFrame } from "../page/SiteFrame.tsx";
import { LoadingPanel } from "./LoadingPanel.tsx";
import { ProfileHeading } from "./ProfileHeading.tsx";
import { ProfilePanels } from "./ProfilePanels.tsx";
import { StartPanel } from "./StartPanel.tsx";
import { useProfilePage } from "./useProfilePage.ts";
import { WaitPanel } from "./WaitPanel.tsx";
import "./profile.css";
import "./who.css";
import "./story.css";
import "./activity.css";

export function ProfilePage() {
  const { reader, view, nameForm, retry, connectButton, leave } = useProfilePage();
  const connectedHere = reader.link.kind === "own" ? (reader.me?.address ?? null) : null;
  return (
    <SiteFrame section="Profile">
      <main className="page page--column profile" id="main">
        <ProfileHeading reader={reader} />
        <StartPanel
          hidden={view.kind !== "start"}
          isConnected={reader.me !== null}
          connectButton={connectButton}
        />
        <LoadingPanel hidden={view.kind !== "loading"} />
        <WaitPanel
          waiting={view.kind === "waiting" ? view : null}
          connectedAs={connectedHere}
          onRetry={retry}
          onLeave={leave}
        />
        <ProfilePanels view={view} nameForm={nameForm} onLeave={leave} />
      </main>
    </SiteFrame>
  );
}
