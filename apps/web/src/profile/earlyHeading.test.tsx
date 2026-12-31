import { runInThisContext } from "node:vm";
import { act, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { browserServices, prerenderServices } from "../page/assembleServices.ts";
import { ServicesContext } from "../page/services.ts";
import type { PageServices } from "../page/services.ts";
import { WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { SHOW_READER_HEADING } from "./earlyHeading.ts";
import { ProfilePage } from "./ProfilePage.tsx";

const page = (services: PageServices) => (
  <ServicesContext value={services}>
    <ProfilePage />
  </ServicesContext>
);

const title = () => screen.getByRole("heading", { level: 1 }).textContent;

function drawnAt(search: string): HTMLElement {
  window.history.replaceState(null, "", `/profile/${search}`);
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page(prerenderServices()));
  return container;
}

function runEarlyScript(container: HTMLElement): void {
  const script = container.querySelector("header.profile__head script");
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script as HTMLScriptElement);
  runInThisContext(SHOW_READER_HEADING);
  vi.restoreAllMocks();
}

async function takeOver(container: HTMLElement): Promise<unknown[]> {
  const errors: unknown[] = [];
  await act(async () => {
    hydrateRoot(container, page(browserServices()), {
      onRecoverableError: (error) => errors.push(error),
    });
  });
  return errors;
}

afterEach(() => document.body.replaceChildren());

test.for([
  ["someone else's profile", `?wallet=${WALLET_ADDRESS}`, "Reader profile", "Reader profile"],
  ["one's own page", "", "Your profile", "Your profile"],
  ["a link without an address", "?wallet=hello", "Reader profile", "Your profile"],
])("%s is titled from the first paint", async ([, search, first, later]) => {
  const container = drawnAt(search ?? "");

  runEarlyScript(container);
  expect(title()).toBe(first);
  const errors = await takeOver(container);

  expect(title()).toBe(later);
  expect(errors).toEqual([]);
});
