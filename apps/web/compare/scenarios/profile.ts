import { connectedReader, ownProfile, saving, theirs } from "../profileScenes.ts";
import { announceWallets } from "../fakeBrowserWallets.ts";
import { ADDRESS, FULL, OTHER, profileAnswer, wallet } from "../profileRecords.ts";
import type { Scenario } from "../scenario.ts";

const pressConnect: Scenario["act"] = async (page) => {
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await page.waitForTimeout(300);
};

const visitor: readonly Scenario[] = [
  { name: "profile start", path: "/profile/", answers: {} },
  { name: "profile with no wallet", path: "/profile/", answers: {}, act: pressConnect },
  {
    name: "profile with two wallets",
    path: "/profile/",
    answers: {},
    prepare: (page) => announceWallets(page, [wallet(), wallet({ name: "Other wallet" })]),
    act: pressConnect,
  },
  {
    name: "profile with a refused connection",
    path: "/profile/",
    answers: {},
    prepare: (page) => announceWallets(page, [wallet({ connects: false })]),
    act: pressConnect,
  },
  { name: "profile link without an address", path: "/profile/?wallet=hello", answers: {} },
];

const byLink: readonly Scenario[] = [
  {
    name: "profile loading",
    path: `/profile/?wallet=${ADDRESS}`,
    answers: {},
    prepare: async (page) => {
      await page.route(/\/feed\/profile\?/, () => undefined);
    },
  },
  theirs("profile closed", { status: 404, body: { error: "closed" } }),
  theirs("profile failed", { status: 500, body: {} }),
  theirs("profile of a wallet with none", { status: 200, body: { none: true } }),
  theirs("profile of another reader", profileAnswer(FULL)),
  theirs(
    "profile of another reader with nothing",
    profileAnswer({ name: null, since: null, character: null, visit: null }),
  ),
];

const own: readonly Scenario[] = [
  ownProfile("profile own", profileAnswer(FULL)),
  ownProfile("profile own with nothing", profileAnswer({ name: null, character: null })),
  ownProfile("profile own waiting in line", profileAnswer({ visit: { state: "waiting" } })),
  ownProfile("profile own not yet made", { status: 200, body: { none: true } }),
  connectedReader({
    name: "profile own by link",
    path: `/profile/?wallet=${ADDRESS}`,
    answers: { "/feed/profile": profileAnswer(FULL) },
  }),
  connectedReader({
    name: "profile of another reader while connected",
    path: `/profile/?wallet=${OTHER}`,
    answers: { "/feed/profile": profileAnswer({ ...FULL, wallet: OTHER }) },
  }),
  {
    name: "profile after disconnecting",
    path: "/profile/",
    answers: { "/feed/profile": profileAnswer(FULL) },
    prepare: (page) => announceWallets(page, [wallet()]),
    act: async (page) => {
      await pressConnect(page);
      await page.getByRole("button", { name: "Disconnect" }).click();
    },
  },
];

const names: readonly Scenario[] = [
  saving("profile name saved", "Robin", { message: "", signing: "signs" }),
  saving("profile name unchanged", "Sam", { message: "", signing: "signs" }),
  saving("profile name being signed", "Robin", { message: "", signing: "never-answers" }),
  saving("profile name not signed", "Robin", { message: "", signing: "refuses" }),
  saving("profile name turned down", "Robin", {
    message: "Robin is another reader's name. Pick another one.",
    signing: "signs",
  }),
];

export const scenarios: readonly Scenario[] = [...visitor, ...byLink, ...own, ...names];
