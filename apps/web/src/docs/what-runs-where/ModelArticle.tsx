import { Fragment } from "react";
import { explorerAddressOf } from "../solanaAccounts.ts";
import type { ListedAccount, ModelRow } from "./modelRow.ts";

function AccountEntry({ label, account, query = "", after }: ListedAccount) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <a href={`${explorerAddressOf(account)}${query}`} target="_blank" rel="noopener">
          <code>{account}</code>
        </a>
        {after}
      </dd>
    </div>
  );
}

function MoreLinks({ links }: Pick<ModelRow, "links">) {
  return (
    <p className="ab__more">
      {links.map(({ label, href }, index) => (
        <Fragment key={href}>
          {index > 0 && " "}
          <a href={href}>
            {`${label} `}
            <span aria-hidden="true">→</span>
          </a>
        </Fragment>
      ))}
    </p>
  );
}

export function ModelArticle({ where, title, story, accounts, links }: ModelRow) {
  return (
    <article className="ab__row">
      <p className="hud">{where}</p>
      <h3>{title}</h3>
      {story.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {accounts.length > 0 && (
        <dl className="ab__ids">
          {accounts.map((entry) => (
            <AccountEntry key={entry.account} {...entry} />
          ))}
        </dl>
      )}
      <MoreLinks links={links} />
    </article>
  );
}
