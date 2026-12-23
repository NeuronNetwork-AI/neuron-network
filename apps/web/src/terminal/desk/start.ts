import { renderWallet } from "../holder/passes.ts";
import { CHAT_KEY, CHAT_MODEL_KEY, RAIL_KEY, REMOVED_VIEW_KEY, TYPED_KEY } from "../memory/keys.ts";
import { parseTyped } from "../memory/typed.ts";
import { Timers } from "../../timers/Timers.ts";
import { bring, stopBringing } from "./bringing.ts";
import type { Desk } from "./Desk.ts";
import { setRail } from "./drawer.ts";
import { check } from "./opening.ts";
import { showRecents } from "./shelf.ts";
import { converse } from "./speak.ts";
import { loadNow } from "./storyNow.ts";
import { follow } from "./stream.ts";

function bringBackTab(desk: Desk): void {
  const chat = desk.tab.read(CHAT_KEY) || null;
  const chatModel = desk.tab.read(CHAT_MODEL_KEY) || null;
  desk.change({ typed: parseTyped(desk.tab.read(TYPED_KEY)) });
  converse(desk, (conversation) => ({ ...conversation, chat, chatModel }));
  showRecents(desk);
  if (chat) bring(desk);
}

function stop(desk: Desk): void {
  stopBringing(desk);
  desk.timers.stop();
  desk.closeStream();
  desk.hasFollowed = false;
}

export function start(desk: Desk): () => void {
  desk.timers = new Timers();
  setRail(desk, desk.device.read(RAIL_KEY) === "1");
  desk.device.remove(REMOVED_VIEW_KEY);
  document.documentElement.classList.remove("pre-rail", "pre-chat");
  bringBackTab(desk);
  const unsubscribe = desk.wallet.subscribe(() => renderWallet(desk));
  void desk.wallet.resume().then(() => renderWallet(desk));
  return () => {
    unsubscribe();
    stop(desk);
  };
}

export async function refresh(desk: Desk): Promise<void> {
  const isFirst = !desk.hasFollowed;
  desk.hasFollowed = true;
  const checked = check(desk);
  if (isFirst) {
    await checked;
    follow(desk);
  }
  await loadNow(desk);
}
