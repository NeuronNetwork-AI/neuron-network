import { act, fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import type { Slip } from "../../../../packages/private-question/ask/index.ts";
import { renderPage } from "../testing/renderPage.tsx";
import { answered, ScriptedTalk, words } from "../testing/ScriptedTalk.ts";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { PrivatePage } from "./PrivatePage.tsx";
import type { LeftQuestion, Waiting } from "./waiting/waiting.ts";

const TRIAL = { model: "aa", machines: [{ machine: "m1", lockKey: "" }] };
const SLIP: Slip = {
  key: "left",
  locked: { suite: "", openings: [], fingerprint: "", body: "" },
  sent: new Uint8Array(),
  answerKeys: new Map(),
};
const QUESTION = "Is this rash serious?";
const OFFER = /You left a question here/;
const CAN_LEAVE = /You can close it while you wait/;

async function openPage({ hasLeft = false, canKeep = true } = {}) {
  const kept: string[] = [];
  const place = {
    keep: async ({ key }: Slip) => {
      if (!canKeep) throw new Error("This browser keeps nothing.");
      kept.push(key);
    },
    forget: async () => void kept.splice(0),
  };
  const left: LeftQuestion = { slip: SLIP, question: QUESTION, place };
  if (hasLeft) kept.push(SLIP.key);
  const waiting: Waiting = { newPlace: () => place, find: async () => (hasLeft ? left : null) };
  const talk = new ScriptedTalk();
  serverRoutes({});
  await act(async () =>
    renderPage(<PrivatePage trial={TRIAL} open={async () => talk} waiting={waiting} />),
  );
  return { talk, kept };
}

const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

async function ask(text: string) {
  fireEvent.change(screen.getByLabelText("Your question"), { target: { value: text } });
  await press("Lock and ask");
}

test("a question left behind is offered without its words, and its answer comes in when asked for", async () => {
  const { talk, kept } = await openPage({ hasLeft: true });
  expect(screen.getByText(OFFER)).toBeTruthy();
  expect(screen.queryByText(QUESTION)).toBeNull();

  await press("Get the answer");
  await talk.tell(words("It may be heat."));
  expect(screen.queryByText(OFFER)).toBeNull();
  expect(screen.getByText(QUESTION)).toBeTruthy();
  expect(screen.getByText(CAN_LEAVE)).toBeTruthy();
  expect(kept).toEqual(["left"]);
  await talk.tell(answered("It may be heat."));

  expect(screen.getByText("It may be heat.")).toBeTruthy();
  expect([talk.cameBackTo, talk.asked, kept]).toEqual([[SLIP], [], []]);
});

test("a question left behind can be forgotten, here and at the site", async () => {
  const { talk, kept } = await openPage({ hasLeft: true });

  await press("Forget it");

  expect(screen.queryByText(OFFER)).toBeNull();
  expect([talk.forgotten, talk.cameBackTo, kept]).toEqual([[SLIP], [], []]);
});

test("while a question waits the page says it can be closed, and nothing is kept once it is over", async () => {
  const { talk, kept } = await openPage();
  expect(screen.queryByText(OFFER)).toBeNull();
  await ask(QUESTION);
  expect(screen.queryByText(CAN_LEAVE)).toBeNull();

  await talk.tell({ step: "left", slip: { ...SLIP, key: "new" } });
  expect(screen.getByText(CAN_LEAVE)).toBeTruthy();
  expect(kept).toEqual(["new"]);
  await talk.tell(answered("Yes."));

  expect(screen.queryByText(CAN_LEAVE)).toBeNull();
  expect(kept).toEqual([]);
});

test("a stopped question isn't kept", async () => {
  const { talk, kept } = await openPage();
  await ask(QUESTION);
  await talk.tell({ step: "left", slip: SLIP });

  await press("Stop");

  expect(kept).toEqual([]);
  expect(screen.queryByText(CAN_LEAVE)).toBeNull();
});

test("a browser that keeps nothing still gets its answer, and isn't told it can leave", async () => {
  const { talk } = await openPage({ canKeep: false });
  await ask(QUESTION);
  await talk.tell({ step: "left", slip: SLIP });
  expect(screen.queryByText(CAN_LEAVE)).toBeNull();

  await talk.tell(answered("Yes."));

  expect(screen.getByText("Yes.")).toBeTruthy();
});
