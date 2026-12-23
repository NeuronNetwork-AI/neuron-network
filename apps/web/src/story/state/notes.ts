import { shortAddress } from "../../wallet/address.ts";
import type { Chain, Hello, Model } from "../feed/events.ts";
import { note } from "./logEntries.ts";
import type { NewEntry } from "./logEntries.ts";
import { counted } from "./numbers.ts";

const TECHNICAL = "note note--tech";

export function modelLine({ name, bytes, sha256, program }: Model, chain: number | null): string {
  const named = name ? `${name} ` : "";
  const size = (bytes / 1e6).toFixed(1);
  const onChain = chain ? ` · chain #${chain}` : "";
  return `Model ${named}· ${size} MB, locked on chain · fingerprint ${sha256.slice(0, 12)}… · program ${shortAddress(program)}${onChain}`;
}

export function helloNotes({ model, cast }: Hello): readonly NewEntry[] {
  const named = model.name ? `${model.name} ` : "";
  const accounts = model.partCount ? ` in ${model.partCount + 1} accounts` : "";
  const size = `${counted(model.bytes)} bytes${accounts}`;
  const online = `${cast.length - 1} characters online`;
  const sessions = model.isShared
    ? `${online}, sharing one story session; every word is chosen on chain`
    : `${online}, each a session account; every word is chosen on chain`;
  const locked = `Model ${named}${model.sha256.slice(0, 16)}… locked on chain (${size})`;
  return [note(locked, TECHNICAL), note(sessions, TECHNICAL)];
}

function restartNote({ chain, model }: Chain): string {
  const fingerprint = model.sha256.slice(0, 16);
  if (model.isGenesis) {
    return `Neuron Network started fresh (#${chain}). The model is in the new chain from its first block (${fingerprint}…), and the story carries on.`;
  }
  return `Neuron Network started fresh (#${chain}). The model was uploaded and locked again (${fingerprint}…), and the story carries on.`;
}

function carriedOnNote({ chain, model, isKept }: Chain): string {
  const fingerprint = model.sha256.slice(0, 16);
  if (isKept) {
    return `Same chain as before (#${chain}): Neuron Network carried on from where it stopped, with the model locked in its first block (${fingerprint}…).`;
  }
  return `Neuron Network started fresh (#${chain}), with the model in its first block (${fingerprint}…).`;
}

export function chainNotes(event: Chain): readonly NewEntry[] {
  if (!event.isUpdate) return [note(restartNote(event), TECHNICAL)];
  const back = note("The characters are back, and the story picks up where it left off.");
  return [back, note(carriedOnNote(event), TECHNICAL)];
}

export function chapterNote(chapter: number, opening: string | null): NewEntry {
  const title = `Chapter ${counted(chapter)}`;
  if (!opening) return note(title, "chapter");
  return note(`${title} · ${opening.replace(/,$/, "")}`, "chapter");
}
