import type { Page } from "playwright-core";
import {
  checkStatus,
  connectWallet,
  join,
  linkMachine,
  loadForever,
  openQuestions,
  openRow,
  rescanAfterResize,
} from "../operators/acts.ts";
import { BASE, EMPTY, failing, MANY, MINE, ok } from "../operators/answers.ts";
import type { Answer, Scenario } from "../scenario.ts";

type Act = (page: Page) => Promise<void>;

const LINK = ok({ message: "the words", at: 1_800_000_000 });

function on(name: string, answers: Record<string, Answer>, act?: Act, hash = ""): Scenario {
  const scenario = { name: `operators ${name}`, path: `/operators/${hash}`, answers };
  if (!act) return scenario;
  return {
    ...scenario,
    act: async (page) => {
      await act(page);
      await rescanAfterResize(page);
    },
  };
}

const listed = (name: string, act?: Act) => on(name, BASE, act);
const lending = (name: string, mine: Answer, act: Act = connectWallet) =>
  on(name, { ...BASE, "/feed/operators/mine": mine, "/feed/operators/link": LINK }, act);
const byHand = (name: string, act?: Act) => on(name, BASE, act, "#manual");
const choose = (name: string) => (page: Page) => page.getByRole("radio", { name }).first().check();

const listStates = [
  listed("listed"),
  on("loading", BASE, loadForever),
  on("empty", { ...BASE, "/feed/operators/list": ok(EMPTY) }),
  on("not collected", {}),
  on("unreachable", { "/feed/operators/list": failing(500) }),
  on("second page", { ...BASE, "/feed/operators/list": ok(MANY) }, (page) =>
    page.getByRole("button", { name: "Next" }).click(),
  ),
  listed("numbers of a writer", (page) => openRow(page, 0)),
  listed("numbers of a checker", (page) => openRow(page, 2)),
  listed("numbers of a pending machine", (page) => openRow(page, 4)),
  listed("questions open", openQuestions),
];

const machineStates = [
  lending("own machines", MINE),
  lending("no own machines", ok({ machines: [] })),
  lending("lending closed", failing(404)),
  lending("own machines failed", failing(503)),
  lending("signed link", MINE, linkMachine),
  lending("unsigned link", MINE, (page) => linkMachine(page, true)),
  on("status let in", { ...BASE, "/feed/operators/status": ok({ state: "invited" }) }, checkStatus),
  on("status refused", { ...BASE, "/feed/operators/status": failing(429) }, checkStatus),
];

const setupStates = [
  byHand("by hand"),
  byHand("by hand on a mac", choose("Mac")),
  byHand("by hand on linux", choose("Linux")),
  byHand("one model picked", (page) => page.getByRole("checkbox", { name: "SmolLM2" }).click()),
  byHand("last model kept", async (page) => {
    await page.getByRole("checkbox", { name: "SmolLM2" }).click();
    await page.getByRole("checkbox", { name: "Qwen3 4B" }).click();
  }),
  listed("join", join),
  listed("join with everything", async (page) => {
    await join(page);
    await page.getByRole("checkbox", { name: /Check the chain/ }).check();
    await page.getByRole("checkbox", { name: /Keep it running/ }).check();
    await page.getByRole("dialog").getByRole("radio", { name: "Windows" }).check();
  }),
  listed("join with no job", async (page) => {
    await join(page);
    await page.getByRole("checkbox", { name: /Write answers/ }).uncheck();
  }),
];

export const scenarios: readonly Scenario[] = [...listStates, ...machineStates, ...setupStates];
