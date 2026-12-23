import { useEffect, useLayoutEffect, useRef } from "react";
import { closeCommands } from "../../composer/actions.ts";
import type { Desk } from "../../desk/Desk.ts";
import { titleOf } from "../../desk/title.ts";
import { usePart } from "../useDesk.ts";
import { fit } from "./fit.ts";

function useKeptFocus(desk: Desk, box: { readonly current: HTMLTextAreaElement | null }) {
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return undefined;
    desk.box.arrived(node, () => fit(node));
    return () => {
      desk.box.leaving(node);
      closeCommands(desk);
    };
  }, [desk, box]);
}

function useRefitForTitle(desk: Desk, box: { readonly current: HTMLTextAreaElement | null }) {
  const title = usePart(desk, titleOf);
  const fitted = useRef(title);
  useLayoutEffect(() => {
    if (fitted.current === title) return;
    fitted.current = title;
    if (box.current) fit(box.current);
  }, [title, box]);
}

export function useBox(desk: Desk) {
  const box = useRef<HTMLTextAreaElement>(null);
  const draft = usePart(desk, (state) => state.draft);
  const asked = usePart(desk, (state) => state.boxFocus);
  useKeptFocus(desk, box);
  useRefitForTitle(desk, box);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node || node.value === draft) return;
    node.value = draft;
    fit(node);
  }, [draft]);
  useEffect(() => desk.box.focusIfAsked(box.current, asked), [desk, asked]);
  useEffect(() => {
    const refit = () => box.current && fit(box.current);
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, []);
  return box;
}
