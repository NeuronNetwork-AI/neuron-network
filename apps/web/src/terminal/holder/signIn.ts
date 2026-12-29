import { flushSync } from "react-dom";
import { toBase64 } from "../../wallet/base64.ts";
import { shortAddress } from "../../wallet/address.ts";
import type { ConnectedWallet } from "../../wallet/wallet.ts";
import type { WordsToSign } from "../../wallet/wordsToSign.ts";
import { hasLines } from "../conversation/conversation.ts";
import type { Desk } from "../desk/Desk.ts";
import { setPick } from "../desk/leave.ts";
import { announce } from "../desk/speak.ts";
import { PASS_KEY } from "../memory/keys.ts";
import { openModel } from "../models/choice.ts";
import type { Model } from "../models/model.ts";
import { dollars } from "../words.ts";
import { postHolder } from "./holderAnswer.ts";
import { listWallets } from "./listWallets.ts";
import type { Pass } from "../../wallet/pass.ts";
import { inWindow, readPass, renderWallet, say, settlePass } from "./passes.ts";

const APPROVE = "Approve the message in your wallet. Signing it is free and moves no funds.";
const NOT_SIGNED = "The wallet didn't sign, so nothing changed. Pick it again to try once more.";

async function signatureOf(desk: Desk, wallet: ConnectedWallet, words: WordsToSign) {
  say(desk, APPROVE);
  try {
    return await wallet.signWords(words);
  } catch {
    say(desk, NOT_SIGNED, true);
    listWallets(desk);
    return null;
  }
}

function refused(desk: Desk, message: string, holdsNone: boolean): void {
  say(desk, message, true);
  if (holdsNone) inWindow(desk, { showsFoot: openModel(desk.state().models) !== null });
  listWallets(desk);
}

async function askForPass(desk: Desk, wallet: ConnectedWallet): Promise<Pass | null> {
  say(desk, "Getting the sign-in message ready…");
  const first = await postHolder(desk.server, { wallet: wallet.address });
  if (!first.words) {
    refused(desk, first.message, first.holdsNone);
    return null;
  }
  const signature = await signatureOf(desk, wallet, first.words);
  if (!signature) return null;
  say(desk, "Checking what the wallet holds…");
  const body = { message: first.words.text, signature: toBase64(signature) };
  const second = await postHolder(desk.server, body);
  if (!second.pass) refused(desk, second.message, second.holdsNone);
  return second.pass;
}

function welcome(desk: Desk, model: Model, { wallet, minUsd }: Pass): void {
  const { picked, conversation } = desk.state();
  const holds = minUsd ? `at least ${dollars(minUsd)} of NEURON` : "NEURON";
  const said = `Signed in as ${shortAddress(wallet)}, which holds ${holds}.`;
  if (picked !== model.id && !conversation.chat && !hasLines(conversation)) {
    setPick(desk, model.id);
  }
  const canTalk = desk.state().picked === model.id || conversation.chatModel === model.id;
  const next = canTalk
    ? `You can talk to ${model.name} now.`
    : `Choose ${model.name} in the model list to talk to it.`;
  announce(desk, `${said} ${next}`);
}

function keepPass(desk: Desk, model: Model, pass: Pass): void {
  desk.tab.write(PASS_KEY, JSON.stringify(pass));
  const usable = readPass(desk);
  flushSync(() => inWindow(desk, { isOpen: false }));
  desk.change({ isSigning: false });
  welcome(desk, model, pass);
  settlePass(desk, usable);
}

export async function signIn(desk: Desk, wallet: ConnectedWallet): Promise<void> {
  const model = desk.state().walletWindow.about?.model;
  if (!model || desk.state().isSigning) return;
  desk.change({ isSigning: true });
  try {
    const pass = await askForPass(desk, wallet);
    if (pass) keepPass(desk, model, pass);
  } finally {
    desk.change({ isSigning: false });
    renderWallet(desk);
  }
}
