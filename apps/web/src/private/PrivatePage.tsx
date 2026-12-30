import { SiteFrame } from "../page/SiteFrame.tsx";
import "./private.css";
import { PrivateTalk } from "./PrivateTalk.tsx";
import { openTalk } from "./talk.ts";
import type { OpenTalk } from "./talk.ts";
import type { Trial } from "./trial.ts";
import { waitingInBrowser } from "./waiting/waiting.ts";
import type { Waiting } from "./waiting/waiting.ts";

function NotOpenYet() {
  return (
    <>
      <p className="lead">
        Private questions are rolling out, and you can&apos;t ask one here yet. Your question will
        be locked on your own device, and only the two machines that answer it will be able to read
        it.
      </p>
      <p>
        <a href="/terminal/">Ask a public question</a> in the meantime. It is recorded on the chain
        for anyone to read.
      </p>
    </>
  );
}

type PrivatePageProps = {
  readonly trial: Trial | null;
  readonly open?: OpenTalk;
  readonly waiting?: Waiting;
};

export function PrivatePage({
  trial,
  open = openTalk,
  waiting = waitingInBrowser,
}: PrivatePageProps) {
  return (
    <SiteFrame>
      <main className="page page--column private" id="main">
        <h1>Private questions</h1>
        {trial ? <PrivateTalk trial={trial} openTalk={open} waiting={waiting} /> : <NotOpenYet />}
      </main>
    </SiteFrame>
  );
}
