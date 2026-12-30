import { describe, expect, test } from "vite-plus/test";
import { announceWallets, fakeWallet } from "../../testing/fakeWallet.ts";
import { GUEST_RULES, hello } from "../testing/events.ts";
import { say } from "../testing/fakeFeed.ts";
import { json, stubServer } from "../testing/fakeServer.ts";
import { connectedStory, press, renderStory, textOf, textsOf } from "../testing/renderStory.tsx";

const MARKUP = '<img src=x onerror="1">';
const added = () => document.querySelectorAll("main img");

describe("strangers' words in the take-part bar", () => {
  test("shows wallet names as text in the list to pick from", () => {
    renderStory();
    announceWallets(fakeWallet({ name: `${MARKUP}1` }), fakeWallet({ name: `${MARKUP}2` }));
    say(hello({ guests: GUEST_RULES }));

    press("Connect wallet");

    expect(textsOf(".bar__wallet")).toEqual([`${MARKUP}1`, `${MARKUP}2`]);
    expect(added()).toHaveLength(0);
  });

  test("shows the reader's character and what it said as text", async () => {
    stubServer(() =>
      json({
        name: MARKUP,
        character: { name: MARKUP, about: MARKUP, trait: "kind", type: "girl", love: "kites" },
        visit: { state: "idle", lines: [{ who: MARKUP, line: MARKUP }] },
      }),
    );

    await connectedStory(hello({ guests: GUEST_RULES }));

    expect(textOf("[data-bar-me]")).toBe(MARKUP);
    expect(textOf(".bar__who")).toBe(`${MARKUP} is ${MARKUP}.`);
    expect(textOf(".bar__note")).toContain(`said, "${MARKUP}"`);
    expect(added()).toHaveLength(0);
  });
});
