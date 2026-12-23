import type { ReactNode } from "react";
import type { MenuPage } from "../chrome/links.ts";
import { SiteFooter } from "../chrome/SiteFooter.tsx";
import { SiteHeader } from "../chrome/SiteHeader.tsx";
import { UpdatingLine } from "../server/UpdatingLine.tsx";
import "../styles/index.css";

type SiteFrameProps = {
  readonly menuPage?: MenuPage;
  readonly section?: string;
  readonly children: ReactNode;
};

export function SiteFrame({ children, ...header }: SiteFrameProps) {
  return (
    <>
      <SiteHeader {...header} />
      {children}
      <SiteFooter />
      <UpdatingLine />
    </>
  );
}
