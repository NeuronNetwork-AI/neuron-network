import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import {
  writeReceipt,
  writeShown,
} from "../../../../../packages/private-question/receipt/index.ts";
import type { Shown } from "../../../../../packages/private-question/receipt/index.ts";
import {
  anAnswer,
  ANNA,
  answered,
  BO,
} from "../../../../../packages/private-question/tests/a-receipt.ts";
import { renderPage } from "../../testing/renderPage.tsx";
import { serverRoutes } from "../../testing/serverRoutes.ts";
import { SaveAnswer } from "../SaveAnswer.tsx";
import { ReceiptPage } from "./ReceiptPage.tsx";

const words = (text: string) => new Uint8Array(new TextEncoder().encode(text));
const finding = () => screen.getByRole("region", { name: "What was found" });

function choose(text: string) {
  const asked = serverRoutes({});
  renderPage(<ReceiptPage />);
  const file = new File([text], "saved.json");
  fireEvent.change(screen.getByLabelText("The saved file"), { target: { files: [file] } });
  return asked;
}

async function signedAnswer(): Promise<Shown> {
  const { shown } = await answered();
  return { ...shown, block: null };
}

test("a file with the words shows the conversation, the answer and who signed", async () => {
  const asked = choose(writeShown(await signedAnswer()));

  await within(finding()).findByText("The two machines named below signed this same answer");
  const spoken = within(screen.getByLabelText("The conversation"));
  const lines = [...spoken.getAllByRole("term")].map((term) => [
    term.textContent,
    term.nextElementSibling?.textContent,
  ]);
  expect(lines).toEqual([
    ["Asked", "Is the rash on my arm serious?"],
    ["Answered", "Tell me more."],
    ["Asked", "Ça gratte 🙂"],
    ["Answered", "It is probably harmless. See a doctor if it spreads."],
  ]);
  const signed = screen.getByLabelText("What was signed").textContent;
  expect([ANNA.machine, BO.machine].every((machine) => signed.includes(machine))).toBe(true);
  expect(asked.filter((url) => url.includes("private"))).toEqual([]);
});

test("two signatures alone aren't said to be Neuron Network's", async () => {
  choose(writeShown(await signedAnswer()));

  expect(await within(finding()).findByText(/anybody can sign a file/)).toBeTruthy();
});

test("a receipt alone is checked, and shows no words because it has none", async () => {
  choose(writeReceipt(await signedAnswer()));

  expect(await within(finding()).findByText(/This file holds no words/)).toBeTruthy();
  expect(screen.queryByLabelText("The conversation")).toBeNull();
});

const changes: [string, (shown: Shown) => Shown, RegExp][] = [
  [
    "an answer that was changed",
    (shown) => ({ ...shown, answer: anAnswer({ words: words("It is serious.") }) }),
    /answer in this file isn't the one/,
  ],
  [
    "a time that was changed",
    (shown) => ({ ...shown, receipt: { ...shown.receipt, at: 1 } }),
    /didn't sign this/,
  ],
  [
    "one machine named twice",
    (shown) => ({
      ...shown,
      receipt: { ...shown.receipt, machines: [ANNA.machine, ANNA.machine] },
    }),
    /names one machine twice/,
  ],
];

test.for(changes)("%s is caught, and none of the words are shown", async ([, change, why]) => {
  choose(writeShown(change(await signedAnswer())));

  expect(await within(finding()).findByText(why)).toBeTruthy();
  expect(screen.queryByLabelText("The conversation")).toBeNull();
});

test.for(["", "{}", "a holiday photo"])(
  "a file that isn't a saved answer is told: %s",
  async (text) => {
    choose(text);

    expect(await within(finding()).findByText("This isn't a saved private answer.")).toBeTruthy();
  },
);

test.for([
  ["Save with the words", "private-answer.json", /These are the words they signed/],
  ["Save the receipt alone", "private-receipt.json", /This file holds no words/],
] as const)("%s gives a file this page can check", async ([button, name, said]) => {
  const saved: { file?: Blob; name?: string } = {};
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
  renderPage(<SaveAnswer answered={await signedAnswer()} />);
  fireEvent.click(screen.getByText(button));
  await waitFor(() => expect(saved.name).toBe(name));

  choose((await saved.file?.text()) ?? "");

  expect(await within(finding()).findByText(said)).toBeTruthy();
});
