import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { prefersLessMotion } from "../log/browserFrames.ts";
import type { CastMember, Reader } from "../state/storyState.ts";
import { downTo, hasMoreSideways, isRow, sidewaysTo } from "./castScroll.ts";
import type { Scroll } from "./castScroll.ts";

function writingCard(list: HTMLElement | null) {
  return list?.querySelector<HTMLElement>(".who.is-speaking") ?? null;
}

function scrollTo(box: HTMLElement, scroll: Scroll | null): void {
  if (scroll) box.scrollBy({ ...scroll, behavior: prefersLessMotion() ? "auto" : "smooth" });
}

function revealInRow(box: HTMLElement, card: HTMLElement): void {
  scrollTo(box, sidewaysTo(box.getBoundingClientRect(), card.getBoundingClientRect()));
}

function revealReader(box: HTMLElement, card: HTMLElement): void {
  if (isRow(box)) return revealInRow(box, card);
  scrollTo(box, downTo(box, box.getBoundingClientRect(), card.getBoundingClientRect()));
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
    const card = writingCard(members.current);
    if (box.current && card && isRow(box.current)) revealInRow(box.current, card);
    if (cast) measure();
  }, [cast, measure]);
  useLayoutEffect(() => {
    const card = writingCard(guests.current);
    if (box.current && card) revealReader(box.current, card);
    if (box.current?.querySelector(".who:not(:has(.sk))")) measure();
  }, [readers, me, measure]);
  return { box, members, guests, hasMore, measure };
}
