import { SiteFrame } from "../page/SiteFrame.tsx";
import "./notFound.css";

export function NotFoundPage() {
  return (
    <SiteFrame>
      <main className="wrap lost" id="main">
        <p className="caption">404</p>
        <h1>This page isn&apos;t on chain.</h1>
        <p>The link may be old or mistyped. The model is still writing, though.</p>
        <div className="lost__cta">
          <a className="btn btn--primary" href="/">
            Go to the home page
          </a>
          <a className="btn btn--secondary" href="/story/">
            Watch the live story
          </a>
        </div>
      </main>
    </SiteFrame>
  );
}
