import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { StatusForm } from "./StatusForm.tsx";

function ask(given: FakeAnswer, key = "  MachineKey111  "): string[] {
  const asked = serverRoutes({ "/feed/operators/status": given });
  renderPage(<StatusForm />);
  const input = screen.getByLabelText("Has a machine been let in? Its address:");
  fireEvent.change(input, { target: { value: key } });
  fireEvent.click(screen.getByRole("button", { name: "Check" }));
  return asked;
}

test("the check asks about the address with the spaces around it removed", () => {
  const asked = ask(answer(200, { state: "invited" }), "  a b&c=1  ");

  expect(asked).toEqual(["http://127.0.0.1:4174/feed/operators/status?key=a%20b%26c%3D1"]);
});

test.for([
  [
    "a machine let in",
    answer(200, { state: "invited" }),
    "Let in. Your machine takes work by itself now.",
  ],
  [
    "a machine still waiting",
    answer(200, { state: "waiting" }),
    "Waiting. The team has your request and hasn't let the machine in yet. Leave it running.",
  ],
  [
    "an address that never asked",
    answer(200, { state: "unknown" }),
    "Not known. This address hasn't asked to join. Start the machine, and check that it can reach neuronnetwork.dev.",
  ],
  [
    "a state never heard of",
    answer(200, { state: "toString" }),
    "The check gave an answer this page doesn't know.",
  ],
  [
    "an answer that isn't JSON",
    () => new Response("<html>"),
    "The check gave an answer this page doesn't know.",
  ],
  [
    "a refused address",
    answer(400, {}),
    "That isn't a machine's address. It is the one the program prints on its first start.",
  ],
  ["too many checks", answer(429, {}), "Too many checks. Try again in a few seconds."],
  ["a server that is down", answer(503, {}), "Requests to join aren't being taken here right now."],
  [
    "a check that can't reach the server",
    () => Promise.reject(new TypeError("down")),
    "The check didn't get through. Try again in a moment.",
  ],
] as const)("%s is told what that means", async ([, given, said]) => {
  ask(given);

  expect(await screen.findByText(said)).toBeTruthy();
});
