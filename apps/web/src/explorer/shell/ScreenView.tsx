import { AddressPage } from "../address/AddressPage.tsx";
import { BlockPage } from "../block/BlockPage.tsx";
import { HomeWaiting } from "../home/HomeWaiting.tsx";
import { ModelHome } from "../home/ModelHome.tsx";
import { NetworkHome } from "../home/NetworkHome.tsx";
import { LiveOverview } from "../overview/LiveOverview.tsx";
import { LiveWaiting } from "../overview/LiveWaiting.tsx";
import { FailureNotice } from "../parts/FailureNotice.tsx";
import { Heading } from "../parts/Heading.tsx";
import { AroundContext } from "../parts/surroundings.ts";
import { TransactionPage } from "../transaction/TransactionPage.tsx";
import type { Actions } from "../session/actions.ts";
import type { Screen, ScreenBody } from "../session/screen.ts";
import { SEARCH_HELP } from "../network/search.ts";
import { DetailWaiting } from "./DetailWaiting.tsx";

type Of<Kind extends ScreenBody["kind"]> = Extract<ScreenBody, { kind: Kind }>;

function Waiting({ route, title, network }: Of<"waiting">) {
  if (route.name !== "home") return <DetailWaiting route={route} title={title} />;
  if (network === "live") return <LiveWaiting />;
  return <HomeWaiting isDevnet={network === "devnet"} />;
}

function Home({ report, heading, rows, fresh }: Of<"home">) {
  if (report.kind === "model") return <ModelHome report={report} rows={rows} fresh={fresh} />;
  return <NetworkHome report={report} heading={heading} blocks={report.blocks} fresh={fresh} />;
}

function Failure({ title, isHome, words }: Of<"failure">) {
  return (
    <>
      {isHome ? (
        <div className="ex-title">
          <h1>{title}</h1>
        </div>
      ) : (
        <Heading title={title} />
      )}
      <FailureNotice words={words} />
    </>
  );
}

function Body({ screen }: { readonly screen: ScreenBody }) {
  switch (screen.kind) {
    case "refused":
      return (
        <div className="notice">
          <p>{SEARCH_HELP}</p>
        </div>
      );
    case "waiting":
      return <Waiting {...screen} />;
    case "live":
      return <LiveOverview {...screen} />;
    case "home":
      return <Home {...screen} />;
    case "block":
      return <BlockPage report={screen.report} onLive={screen.onLive} />;
    case "transaction":
      return <TransactionPage report={screen.report} />;
    case "address":
      return <AddressPage {...screen} />;
    case "failure":
      return <Failure {...screen} />;
  }
}

export function ScreenView({ screen, actions }: { screen: Screen; actions: Actions }) {
  if (screen.kind === "empty") return <h1 className="sr-only">Neuron Explorer</h1>;
  return (
    <AroundContext.Provider value={{ ...screen, actions }}>
      <Body key={screen.kind} screen={screen} />
    </AroundContext.Provider>
  );
}
