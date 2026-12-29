import type { ReactNode } from "react";
import type { MenuPage } from "../chrome/links.ts";
import { SiteFooter } from "../chrome/SiteFooter.tsx";
import { SiteHeader } from "../chrome/SiteHeader.tsx";
import { DustBackdrop } from "../dust/backdrop/DustBackdrop.tsx";
import { UpdatingLine } from "../server/UpdatingLine.tsx";
import "../styles/index.css";

type SiteFrameProps = {
  readonly menuPage?: MenuPage;
  readonly children: ReactNode;
};

export function SiteFrame({ children, ...header }: SiteFrameProps) {
  return (
    <>
      <DustBackdrop />
      <SiteHeader {...header} />
      {children}
      <SiteFooter />
      <UpdatingLine />
    </>
  );
}
