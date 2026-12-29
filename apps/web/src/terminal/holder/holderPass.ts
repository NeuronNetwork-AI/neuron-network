import type { Desk, PassWait } from "../desk/Desk.ts";
import { announce } from "../desk/speak.ts";
import { PASS_KEY } from "../memory/keys.ts";
import { shortAddress } from "../../wallet/address.ts";
import type { Model } from "../models/model.ts";
import { openWallet } from "./openWallet.ts";
import type { Pass } from "../../wallet/pass.ts";
import { readPass, renderWallet } from "./passes.ts";

function startWaiting(): PassWait {
  let resolve: PassWait["resolve"] = () => undefined;
  const promise = new Promise<Pass | null>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

export function holderPass(desk: Desk, model: Model): Promise<Pass | null> {
  const wallet = desk.wallet.current();
  const pass = readPass(desk);
  if (pass && (!wallet || wallet.address === pass.wallet)) return Promise.resolve(pass);
  if (desk.passWait) {
    if (!desk.state().walletWindow.isOpen) openWallet(desk, model);
    return desk.passWait.promise;
  }
  desk.passWait = startWaiting();
  openWallet(desk, model);
  return desk.passWait.promise;
}

export function disconnect(desk: Desk): void {
  const address = desk.wallet.current()?.address ?? readPass(desk)?.wallet;
  desk.wallet.forget();
  desk.tab.remove(PASS_KEY);
  renderWallet(desk);
  const gone = address
    ? `Disconnected ${shortAddress(address)}. Its sign-in on this page has ended.`
    : "No wallet is connected.";
  announce(desk, gone);
}
