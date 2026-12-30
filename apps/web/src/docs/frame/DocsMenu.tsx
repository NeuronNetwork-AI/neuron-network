import { CLOSE_MENU_ON_NARROW } from "./closeMenuEarly.ts";
import { DOCS_GROUPS, placeOf } from "./docsPages.ts";
import type { DocsGroup } from "./docsPages.ts";

type DocsMenuProps = {
  readonly path: string;
};

function MenuGroup({ group: { group, pages }, path }: DocsMenuProps & { group: DocsGroup }) {
  return (
    <>
      <p className="docs__group">{group}</p>
      <ul>
        {pages.map(({ label, href }) => (
          <li key={href}>
            <a href={href} aria-current={href === path ? "page" : undefined}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

export function DocsMenu({ path }: DocsMenuProps) {
  return (
    <>
      <details className="docs__menu" open suppressHydrationWarning>
        <summary>{placeOf(path).current?.label ?? "Menu"}</summary>
        <nav aria-label="Docs">
          {DOCS_GROUPS.map((group) => (
            <MenuGroup key={group.group} group={group} path={path} />
          ))}
        </nav>
      </details>
      <script dangerouslySetInnerHTML={{ __html: CLOSE_MENU_ON_NARROW }} />
    </>
  );
}
