import { StrictMode } from "react";
import type { ReactElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { browserServices, prerenderServices } from "./assembleServices.ts";
import { PageProblem } from "./PageProblem.tsx";
import { ServicesContext } from "./services.ts";
import type { PageServices } from "./services.ts";

function withServices(content: ReactElement, services: PageServices): ReactElement {
  return (
    <StrictMode>
      <PageProblem>
        <ServicesContext value={services}>{content}</ServicesContext>
      </PageProblem>
    </StrictMode>
  );
}

export function openPage(content: ReactElement): ReactElement {
  if (typeof document === "undefined") return withServices(content, prerenderServices());
  const page = withServices(content, browserServices());
  const container = document.getElementById("page");
  if (container) hydrateRoot(container, page);
  return page;
}
