import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useServices } from "../page/services.ts";
import { profileView, shownWallet } from "./profileView.ts";
import type { ProfileView } from "./profileView.ts";
import { useNameForm } from "./useNameForm.ts";
import type { Renaming } from "./useNameForm.ts";
import { useProfile } from "./useProfile.ts";
import { useReader } from "./useReader.ts";
import type { Reader } from "./useReader.ts";
import { useStoryRefresh } from "./useStoryRefresh.ts";
import { shownName } from "./shownName.ts";

function renamingIn(view: ProfileView, { me }: Reader): Renaming | null {
  if (view.kind !== "profile" || !view.isMine || !me) return null;
  const { profile } = view;
  return profile.character ? { wallet: me, profile, character: profile.character } : null;
}

function useTitle(view: ProfileView): void {
  const who = view.kind === "profile" && (view.isMine ? "Your profile" : shownName(view.profile));
  useEffect(() => {
    if (who) document.title = `${who} · Neuron Network`;
  }, [who]);
}

function useLeaving({ link }: Reader) {
  const { wallet } = useServices();
  const connectButton = useRef<HTMLButtonElement>(null);
  const leave = () => {
    flushSync(() => wallet.forget());
    if (link.kind === "own") connectButton.current?.focus();
  };
  return { connectButton, leave };
}

export function useProfilePage() {
  const reader = useReader();
  const { link, me, isResumeOver } = reader;
  const address = me?.address ?? null;
  const { answer, refresh, retry, keep } = useProfile(shownWallet(link, address));
  const view = profileView({ link, me: address, isResumeOver, answer });
  const nameForm = useNameForm(renamingIn(view, reader), keep);
  const isMoving = view.kind === "profile" && view.profile.visit.kind !== "idle";
  useStoryRefresh(isMoving && !nameForm.isSaving, refresh);
  useTitle(view);
  return { reader, view, nameForm, retry, ...useLeaving(reader) };
}
