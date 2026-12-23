import { endedWith, NEW_RULE } from "../conversation/endings.ts";
import type { Desk } from "../desk/Desk.ts";
import { endChat, setPick } from "../desk/leave.ts";
import { closeModels, openModels } from "../desk/menu.ts";
import { hasFinePointer } from "../desk/media.ts";
import { closeReceipt } from "../desk/receiptActions.ts";
import { converse, focusBox } from "../desk/speak.ts";
import { holderPass } from "../holder/holderPass.ts";
import { closeWindow, readPass } from "../holder/passes.ts";
import { chosenModel, openModel } from "./choice.ts";
import type { Model } from "./model.ts";

function startOver(desk: Desk): void {
  endChat(desk);
  closeReceipt(desk);
  const { models, picked } = desk.state();
  const name = chosenModel(models, picked)?.name ?? "the model";
  const note = `The model won't remember anything from this conversation. A new one starts with ${name}.`;
  converse(desk, (conversation) => {
    const forgotten = { ...conversation, numbered: new Map<number, number>() };
    return endedWith(forgotten, note, `${NEW_RULE} with ${name}`);
  });
}

function askIfHeld(desk: Desk, model: Model | null): void {
  if (model?.isHeld && !readPass(desk)) void holderPass(desk, model);
}

export function pickModel(desk: Desk, id: string): void {
  if (!desk.state().models.some((model) => model.id === id)) return;
  const { picked: was, conversation } = desk.state();
  setPick(desk, id);
  if (id !== was && (conversation.chat || conversation.numbered.size > 0)) startOver(desk);
  askIfHeld(desk, chosenModel(desk.state().models, desk.state().picked));
}

export function chooseFromMenu(desk: Desk, model: Model): void {
  closeModels(desk, true);
  if (model.id !== desk.state().picked) pickModel(desk, model.id);
  else askIfHeld(desk, model);
}

export function toggleModels(desk: Desk): void {
  if (desk.state().menuFrom) closeModels(desk, true);
  else openModels(desk);
}

export function keepFreeModel(desk: Desk): void {
  closeWindow(desk);
  const free = openModel(desk.state().models);
  if (free && desk.state().picked !== free.id) pickModel(desk, free.id);
  if (hasFinePointer()) focusBox(desk);
}
