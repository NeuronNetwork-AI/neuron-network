import type { Page } from "playwright-core";
import { announceWallets } from "./fakeBrowserWallets.ts";
import type { Signing } from "./fakeBrowserWallets.ts";
import { ADDRESS, profileAnswer, wallet } from "./profileRecords.ts";
import type { Answer, Scenario } from "./scenario.ts";

const REMEMBERED = { "neuron.wallet": "Testwallet", "neuron.wallet.address": ADDRESS };

export function theirs(name: string, answer: Answer): Scenario {
  return { name, path: `/profile/?wallet=${ADDRESS}`, answers: { "/feed/profile": answer } };
}

export function connectedReader(scenario: Scenario): Scenario {
  return {
    ...scenario,
    storage: REMEMBERED,
    prepare: (page) => announceWallets(page, [wallet()]),
  };
}

export function ownProfile(name: string, answer: Answer): Scenario {
  return connectedReader({ name, path: "/profile/", answers: { "/feed/profile": answer } });
}

type Saving = {
  readonly message: string;
  readonly signing: Signing;
};

function answerForPost(sent: string, turnedDown: string): object {
  if (turnedDown) return { error: "taken", message: turnedDown };
  if (!sent.includes('"signature"')) return { sign: "Neuron Network: my profile" };
  return { ok: true, profile: profileAnswer({ name: "Robin" }).body };
}

async function answerPosts(page: Page, turnedDown: string): Promise<void> {
  await page.route(/\/feed\/profile$/, (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
      },
      json: answerForPost(route.request().postData() ?? "", turnedDown),
    }),
  );
}

export function saving(name: string, typed: string, { message, signing }: Saving): Scenario {
  return {
    ...ownProfile(name, profileAnswer()),
    prepare: async (page) => {
      await announceWallets(page, [wallet({ signing })]);
      await answerPosts(page, message);
    },
    act: async (page) => {
      await page.getByRole("textbox", { name: "Display name" }).fill(typed);
      await page.getByRole("button", { name: "Save name" }).click();
      await page.waitForTimeout(500);
    },
  };
}
