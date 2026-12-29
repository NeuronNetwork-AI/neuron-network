import { act, fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { fakeWords } from "../testing/fakeWords.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";

export const MINE = "/feed/operators/mine";
export const SIGN_IN = "/feed/operators/sign-in";
export const SIGN_OUT = "/feed/operators/sign-out";
export const SIGN_IN_BUTTON = { name: "Sign in to see your machines" };
export const MACHINE = "AbcdEFGHijklMNOPqrstUVWXyz";
export const CONNECT = "Connect your wallet with the button at the top of the page.";
export const HOSTILE = '<img src=x onerror="alert(1)">';

export const machine = (changes: object = {}) => ({
  key: MACHINE,
  status: "trial",
  written: 12,
  wrong: 1,
  ...changes,
});
export const machines = (...rows: object[]) => answer(200, { machines: rows });
export const words = answer(200, fakeWords("the words"));
export const section = () => within(screen.getByRole("region", { name: "Your machines" }));
export const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

export const PASS = { pass: "secret-1", wallet: WALLET_ADDRESS, until: 4_102_444_800_000 };

export function signingIn(...answers: readonly FakeAnswer[]): FakeAnswer {
  const left = [...answers];
  return () => (left.shift() ?? answer(500, {}))();
}
export const signInSteps = [answer(200, fakeWords("my machines")), answer(200, PASS)] as const;
export const signsIn = () => signingIn(...signInSteps);

export function opened(routes: Readonly<Record<string, FakeAnswer>>) {
  const asked = serverRoutes(routes);
  const services = renderPage(<OperatorsPage />);
  return { asked, ...services };
}

export type Signs = (message: Uint8Array) => Uint8Array | Promise<Uint8Array>;
export const refusing =
  (refused: string): Signs =>
  (message) => {
    if (new TextDecoder().decode(message) === refused) throw new Error("User rejected the request");
    return message;
  };

export async function connected(routes: Readonly<Record<string, FakeAnswer>>, signs?: Signs) {
  const page = opened({ [SIGN_IN]: signsIn(), ...routes });
  announceWallets(fakeWallet(signs ? { signs } : {}));
  fireEvent.click(screen.getByRole("button", { name: "Connect wallet to Neuron Network" }));
  await wait(0);
  return page;
}

export async function link(address: string): Promise<void> {
  fireEvent.change(section().getByLabelText("Your machine's address"), {
    target: { value: address },
  });
  fireEvent.click(section().getByRole("button", { name: "Sign and show the command" }));
  await wait(0);
}

export const rows = () =>
  section()
    .queryAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    );
