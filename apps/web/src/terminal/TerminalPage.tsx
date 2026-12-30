import { UpdatingLine } from "../server/UpdatingLine.tsx";
import "../styles/index.css";
import { isHome } from "./conversation/conversation.ts";
import type { Desk } from "./desk/Desk.ts";
import { closeDrawer } from "./desk/drawer.ts";
import { closeReceipt } from "./desk/receiptActions.ts";
import type { TerminalState } from "./desk/state.ts";
import { ThinkingDust } from "./thinking/ThinkingDust.tsx";
import { DustBackdrop } from "../dust/backdrop/DustBackdrop.tsx";
import "./styles/index.css";
import { Composer } from "./view/composer/Composer.tsx";
import { Home } from "./view/home/Home.tsx";
import { Log } from "./view/log/Log.tsx";
import { listens } from "./view/listens.ts";
import { classes } from "./view/log/useIsNew.ts";
import { ModelsMenu } from "./view/menu/ModelsMenu.tsx";
import { ReceiptPanel } from "./view/receipt/ReceiptPanel.tsx";
import { MenuToggle } from "./view/side/MenuToggle.tsx";
import { SideMenu } from "./view/side/SideMenu.tsx";
import { useMenuShown } from "./view/side/useMenuShown.ts";
import { Sprite } from "./view/Sprite.tsx";
import { TopBar } from "./view/top/TopBar.tsx";
import { useDesk, usePart } from "./view/useDesk.ts";
import { useGlobalKeys } from "./view/useGlobalKeys.ts";
import { WalletDialog } from "./view/wallet/WalletDialog.tsx";

function frameOf({ conversation, isMenuHidden, receipt, isDrawerOpen }: TerminalState): string {
  return classes(
    "app",
    isHome(conversation) && "is-home",
    isMenuHidden && "menu-hidden",
    receipt !== null && "has-receipt",
    isDrawerOpen && "menu-open",
  );
}

function Scrim({ desk }: { readonly desk: Desk }) {
  const isShown = usePart(desk, (state) => state.isDrawerOpen || state.receipt !== null);
  const dismiss = () => {
    closeDrawer(desk, true);
    closeReceipt(desk, true);
  };
  return <div className="scrim" hidden={!isShown} ref={listens("click", dismiss)} />;
}

function Main({ desk }: { readonly desk: Desk }) {
  const isDrawerOpen = usePart(desk, (state) => state.isDrawerOpen);
  const isDocked = usePart(desk, (state) => !isHome(state.conversation));
  return (
    <main className="main" id="main" inert={isDrawerOpen}>
      <h1 className="sr-only">Terminal</h1>
      <ThinkingDust desk={desk} />
      <TopBar desk={desk} />
      <div className="screen" ref={desk.bottom.attach}>
        <div className="screen__in">
          <Home desk={desk} />
          <Log desk={desk} />
        </div>
      </div>
      <div className="dock">{isDocked && <Composer desk={desk} />}</div>
      <ModelsMenu desk={desk} />
      <UpdatingLine />
    </main>
  );
}

export function TerminalPage() {
  const desk = useDesk();
  const frame = usePart(desk, frameOf);
  const isMenuShown = useMenuShown(desk);
  useGlobalKeys(desk);
  return (
    <>
      <DustBackdrop isPushed={isMenuShown} />
      <Sprite />
      <a className="skip" href="#cli-input">
        Skip to the message box
      </a>
      <div className={frame}>
        <MenuToggle desk={desk} />
        <SideMenu desk={desk} />
        <Scrim desk={desk} />
        <Main desk={desk} />
        <ReceiptPanel desk={desk} />
      </div>
      <WalletDialog desk={desk} />
    </>
  );
}
