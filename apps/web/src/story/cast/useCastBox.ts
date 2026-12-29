import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { prefersLessMotion } from "../log/browserFrames.ts";
import type { CastMember, Reader } from "../state/storyState.ts";
import { hasMoreSideways, isRow, sidewaysTo } from "./castScroll.ts";

function writingCard(list: HTMLElement | null) {
  return list?.querySelector<HTMLElement>(".who.is-speaking") ?? null;
}

function revealInRow(box: HTMLElement | null, card: HTMLElement | null): void {
  if (!box || !card || !isRow(box)) return;
  const scroll = sidewaysTo(box.getBoundingClientRect(), card.getBoundingClientRect());
  if (scroll) box.scrollBy({ ...scroll, behavior: prefersLessMotion() ? "auto" : "smooth" });
}

type Lists = {
  readonly box: RefObject<HTMLElement | null>;
  readonly members: RefObject<HTMLDivElement | null>;
  readonly guests: RefObject<HTMLDivElement | null>;
};

function useMoreSideways(box: Lists["box"]) {
  const [hasMore, setMore] = useState(false);
  const measure = useCallback(() => {
    if (box.current) setMore(hasMoreSideways(box.current));
  }, [box]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);
  return { hasMore, measure };
}

export function useCastBox(
  cast: readonly CastMember[] | null,
  readers: readonly Reader[],
  me: string | null,
) {
  const box = useRef<HTMLElement>(null);
  const members = useRef<HTMLDivElement>(null);
  const guests = useRef<HTMLDivElement>(null);
  const { hasMore, measure } = useMoreSideways(box);
  useLayoutEffect(() => {
    revealInRow(box.current, writingCard(members.current));
    if (cast) measure();
  }, [cast, measure]);
  useLayoutEffect(() => {
    revealInRow(box.current, writingCard(guests.current));
    if (box.current?.querySelector(".who:not(:has(.sk))")) measure();
  }, [readers, me, measure]);
  return { box, members, guests, hasMore, measure };
}
