import type { ConnectedWallet, WalletChoice } from "../../wallet/wallet.ts";
import type { Desk } from "../desk/Desk.ts";
import { closeDrawer } from "../desk/drawer.ts";
import { closeModels } from "../desk/menu.ts";
import { heldModel, openModel } from "../models/choice.ts";
import type { Model } from "../models/model.ts";
import { isUntouched, listWallets } from "./listWallets.ts";
import { inWindow, renderWallet, say } from "./passes.ts";
import { signIn } from "./signIn.ts";

function signWith(desk: Desk, wallet: ConnectedWallet): void {
  const { name, address } = wallet;
  inWindow(desk, { list: { kind: "signing", name, address } });
  void signIn(desk, wallet);
}

export function openWallet(desk: Desk, model: Model | null): void {
  const about = model ?? heldModel(desk.state().models);
  closeModels(desk, false);
  closeDrawer(desk);
  const free = openModel(desk.state().models);
  inWindow(desk, {
    isOpen: true,
    about: { model: about, freeName: free?.name ?? null, openedAt: Date.now() },
    showsFoot: Boolean(about && free),
    status: "",
    isStatusError: false,
  });
  const wallet = desk.wallet.current();
  if (wallet) return signWith(desk, wallet);
  listWallets(desk);
  void desk.wallet.resume().then((again) => {
    if (again && isUntouched(desk)) signWith(desk, again);
  });
}

function disableChoices(desk: Desk, isPicked: boolean): void {
  const { list } = desk.state().walletWindow;
  if (list.kind === "choices") inWindow(desk, { list: { ...list, isPicked } });
}

export async function connectWith(desk: Desk, choice: WalletChoice): Promise<void> {
  if (desk.isConnecting || desk.state().isSigning) return;
  desk.isConnecting = true;
  disableChoices(desk, true);
  say(desk, `Connecting to ${choice.name}…`);
  const wallet = await desk.wallet.connect(choice).catch(() => null);
  desk.isConnecting = false;
  if (!wallet) {
    disableChoices(desk, false);
    say(desk, "The wallet didn't connect. Nothing was shared.", true);
    return;
  }
  renderWallet(desk);
  signWith(desk, wallet);
}
