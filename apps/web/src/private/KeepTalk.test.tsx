import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import type { Step } from "../../../../packages/private-question/ask/index.ts";
import type { Turn } from "../../../../packages/private-question/index.ts";
import { aQuestion } from "../../../../packages/private-question/tests/a-question.ts";
import { anAnswer, answered } from "../../../../packages/private-question/tests/a-receipt.ts";
import { renderPage } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { PrivatePage } from "./PrivatePage.tsx";
import type { OpenTalk } from "./talk.ts";

const TRIAL = { model: "aa", machines: [{ machine: "m1", lockKey: "" }] };
const PASSPHRASE = "seven green kettles";
const saved: { file?: Blob; name?: string } = {};

beforeEach(() => {
  vi.spyOn(URL, "createObjectURL").mockImplementation((made) => {
    if (made instanceof Blob) saved.file = made;
    return "blob:saved";
  });
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.name = this.download;
  });
  delete saved.file;
  delete saved.name;
});

async function signed(text: string, says: string): Promise<Step> {
  const conversation = { kind: "text" as const, turns: [{ from: "user" as const, text }] };
  const answer = anAnswer({ words: new Uint8Array(new TextEncoder().encode(says)) });
  const { shown } = await answered({ question: aQuestion({ conversation }), answer });
  return { step: "answered", ...shown };
}

function openPage() {
  const startedFrom: (readonly Turn[])[] = [];
  const open: OpenTalk = async (_trial, _site, said) => {
    startedFrom.push(said);
    const ask = async function* (text: string) {
      yield await signed(text, `About ${text}`);
    };
    return { ask, comeBack: () => ask(""), forget: async () => undefined, end: () => undefined };
  };
  serverRoutes({});
  renderPage(<PrivatePage trial={TRIAL} open={open} />);
  return startedFrom;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const shown = () =>
  within(screen.getByRole("list", { name: "Your conversation" }))
    .queryAllByRole("listitem")
    .map((item) => [...item.querySelectorAll(":scope > p")].map((line) => line.textContent));

async function ask(text: string) {
  type("Your question", text);
  press("Lock and ask");
  await screen.findByText(`About ${text}`);
}

async function keep(): Promise<Blob> {
  type("A passphrase, 12 characters or more", PASSPHRASE);
  press("Save it locked");
  await waitFor(() => expect(saved.name).toBe("private-conversation.json"));
  if (!saved.file) throw new Error("Nothing was saved.");
  return saved.file;
}

function openFile(file: Blob, passphrase: string) {
  const files = [new File([file], "kept.json")];
  fireEvent.change(screen.getByLabelText("The locked file"), { target: { files } });
  type("Its passphrase", passphrase);
  press("Open it");
}

const KEPT = "From your file: two machines signed this same answer";

test("a kept conversation opens again, and the next question goes on from it", async () => {
  const startedFrom = openPage();
  await ask("one");
  await ask("two");
  const file = await keep();
  expect(await file.text()).not.toMatch(/About|one"|two"/);

  press("Forget it now");
  openFile(file, PASSPHRASE);

  await waitFor(() =>
    expect(shown()).toEqual([
      ["one", "About one", KEPT],
      ["two", "About two", KEPT],
    ]),
  );
  await ask("three");
  expect(startedFrom).toEqual([
    [],
    [
      { from: "user", text: "one" },
      { from: "model", text: "About one" },
      { from: "user", text: "two" },
      { from: "model", text: "About two" },
    ],
  ]);
});

test("a kept conversation that was forgotten isn't sent with the next question", async () => {
  const startedFrom = openPage();
  await ask("one");
  const file = await keep();
  press("Forget it now");
  openFile(file, PASSPHRASE);
  await screen.findByText(KEPT);

  press("Forget it now");
  await ask("four");

  expect(startedFrom).toEqual([[], []]);
});

test("a wrong passphrase says so and shows nothing", async () => {
  openPage();
  await ask("one");
  const file = await keep();
  press("Forget it now");

  openFile(file, "seven green kettle");

  const said = await screen.findByRole("alert");
  expect(said.textContent).toMatch(/passphrase doesn't open this file/);
  expect(shown()).toEqual([]);
});

test("a short passphrase can't be used", async () => {
  openPage();
  await ask("one");

  type("A passphrase, 12 characters or more", "elevenchars");

  expect(screen.getByRole("button", { name: "Save it locked" })).toHaveProperty("disabled", true);
});

test("there is nothing to keep before an answer", () => {
  openPage();

  expect(screen.queryByText("Keep this conversation")).toBeNull();
});
