import { SiteFrame } from "../page/SiteFrame.tsx";
import "./notFound.css";

export function NotFoundPage() {
  return (
    <SiteFrame>
      <main className="wrap lost" id="main">
        <p className="caption">404</p>
        <h1>Page not found</h1>
        <p>
          There is no page at this address. The link may be out of date, or the address may have
          been mistyped.
        </p>
        <div className="lost__cta">
          <a className="btn btn--primary" href="/">
            Go to the home page
          </a>
          <a className="btn btn--secondary" href="/story/">
            Read the live story
          </a>
        </div>
      </main>
    </SiteFrame>
  );
}
