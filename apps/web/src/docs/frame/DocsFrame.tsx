import type { ReactNode } from "react";
import { SiteFrame } from "../../page/SiteFrame.tsx";
import { DocsMenu } from "./DocsMenu.tsx";
import { headerPageOf } from "./docsPages.ts";
import { OnThisPage } from "./OnThisPage.tsx";
import { Pager } from "./Pager.tsx";
import type { Section } from "./section.ts";
import "./layout.css";
import "./prose.css";
import "./tables.css";
import "./stackedTables.css";
import "./blocks.css";
import "./ends.css";

type DocsFrameProps = {
  readonly path: string;
  readonly sections?: readonly Section[];
  readonly look?: "prose" | "ab" | "hw" | "rm";
  readonly hasCodeBlocks?: boolean;
  readonly children: ReactNode;
};

function mainClassOf(look: string, hasCodeBlocks: boolean): string {
  return ["docs__main", look, ...(hasCodeBlocks ? ["has-copy"] : [])].join(" ");
}

function layoutClassOf(look: string): string {
  return look === "hw" ? "docs__layout docs__layout--wide wrap" : "docs__layout wrap";
}

export function DocsFrame(props: DocsFrameProps) {
  const { path, sections, look = "prose", hasCodeBlocks = false, children } = props;
  return (
    <SiteFrame menuPage={headerPageOf(path)} section="Docs">
      <div className={layoutClassOf(look)}>
        <aside className="docs__side" aria-label="Docs pages">
          <DocsMenu path={path} />
        </aside>
        <main className={mainClassOf(look, hasCodeBlocks)} id="main">
          {children}
          <Pager path={path} />
        </main>
        {sections && (
          <aside className="docs__toc">
            <OnThisPage sections={sections} />
          </aside>
        )}
      </div>
    </SiteFrame>
  );
}
