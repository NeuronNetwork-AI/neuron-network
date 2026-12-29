import { Component } from "react";
import type { ReactNode } from "react";

type PageProblemProps = { readonly children: ReactNode };
type PageProblemState = { readonly hasFailed: boolean };

export class PageProblem extends Component<PageProblemProps, PageProblemState> {
  static getDerivedStateFromError(): PageProblemState {
    return { hasFailed: true };
  }

  override state: PageProblemState = { hasFailed: false };

  override render(): ReactNode {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <main className="wrap" id="main">
        <p role="alert">This page stopped working.</p>
        <button className="btn btn--secondary" type="button" onClick={() => location.reload()}>
          Load it again
        </button>
      </main>
    );
  }
}
