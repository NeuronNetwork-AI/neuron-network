import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ServicesContext } from "../page/services.ts";
import { browserServices } from "../page/assembleServices.ts";
import { HomePage } from "./HomePage.tsx";
import { fakeEnvironment, fakeFeeds, withoutWebGl } from "./testing/fakeStage.ts";

function open(environment = fakeEnvironment()) {
  return render(
    <ServicesContext value={browserServices()}>
      <HomePage environment={() => environment} />
    </ServicesContext>,
  );
}

const found = (selector: string) => document.querySelector(selector);
const inert = () => found("main")?.hasAttribute("inert");

beforeEach(() => {
  document.documentElement.className = "";
  sessionStorage.clear();
  window.scrollTo = () => undefined;
  withoutWebGl();
});

describe("the entry screen", () => {
  beforeEach(() => document.documentElement.classList.add("intro-on"));

  it("holds the page until Enter, then goes and hands the focus to the title", async () => {
    vi.useFakeTimers();
    open();
    expect([screen.queryByRole("dialog") !== null, inert()]).toEqual([true, true]);

    fireEvent.click(screen.getByRole("button", { name: /Enter/ }));
    expect([inert(), sessionStorage.getItem("nn-entered")]).toEqual([false, "1"]);
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.id).toBe("hero-title");
  });

  it("is left by a scroll down but not by a small one", () => {
    open();

    fireEvent.wheel(window, { deltaY: 6 });
    expect(inert()).toBe(true);
    fireEvent.wheel(window, { deltaY: 7 });

    expect(inert()).toBe(false);
  });

  it("is left by the Escape key", () => {
    open();

    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(inert()).toBe(false);
  });
});

describe("a returning visitor", () => {
  it("gets the page with no entry screen, and can ask to see it again", () => {
    sessionStorage.setItem("nn-entered", "1");
    open();
    expect([screen.queryByRole("dialog"), inert()]).toEqual([null, false]);

    fireEvent.click(screen.getByRole("link", { name: "Replay intro" }));

    expect(sessionStorage.getItem("nn-entered")).toBeNull();
  });
});

describe("the page without its drawings", () => {
  it("stands still without WebGL2", () => {
    document.documentElement.classList.add("intro-on");

    open();

    expect(found("#top")?.className).toBe("journey zoom is-still");
    expect(found(".neuron-stage")?.className).toContain("no-gl");
    expect([found(".bg-shader"), found(".zoom__pointer")]).toEqual([null, null]);
  });

  it("stands still with reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));

    open();

    expect(found("#top")?.className).toBe("journey zoom is-still");
    expect(found(".zoom__pointer")).toBeNull();
    expect(document.documentElement.classList.contains("js-reveal")).toBe(false);
  });

  it("shows the live story it is told", () => {
    const feeds = fakeFeeds();
    open(fakeEnvironment({ openFeed: feeds.open }));
    expect(screen.getByText("Recent lines")).toBeDefined();

    act(() => {
      feeds.tell({ type: "turn", n: 1, who: "narrator", kind: "narration" });
      feeds.tell({ type: "text", n: 1, text: "Rain begins." });
    });

    expect(found(".lines")?.textContent).toBe("NarratorRain begins.");
    expect(found(".pill")?.className).toBe("pill is-live");
  });
});
