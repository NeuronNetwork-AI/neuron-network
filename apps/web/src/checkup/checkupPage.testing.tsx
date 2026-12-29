import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vite-plus/test";
import { announceWallets, fakeWallet } from "../testing/fakeWallet.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import type { StandardWallet } from "../wallet/standardWallet.ts";
import { CheckupPage } from "./CheckupPage.tsx";
import { TOKEN } from "./tokenPrograms.ts";
import { OWNER, RENT, VOTE, ZERO_HASH } from "./transactions.testing.ts";

export const report = (changes: object = {}) => ({
  kind: "wallet",
  address: OWNER,
  owner: ZERO_HASH,
  history: { read: 3, all: true, from: 993_600, to: 2_030_400 },
  losses: [],
  delegates: [],
  closers: [],
  fakes: [],
  fakeCount: 0,
  strangers: 0,
  handovers: [],
  tokens: {},
  ...changes,
});

export const approval = (changes: object = {}) => ({
  account: VOTE,
  program: TOKEN,
  mint: RENT,
  delegate: RENT,
  allowed: "5",
  balance: "0",
  decimals: 0,
  any: false,
  covers: true,
  since: null,
  ...changes,
});

export type Answers = {
  readonly scan?: FakeAnswer;
  readonly blockhash?: FakeAnswer;
  readonly permissions?: FakeAnswer;
};

export type Asked = { readonly url: string; readonly body: unknown };

export function openCheckup(answers: Answers = {}, ...wallets: readonly StandardWallet[]) {
  const routes: Readonly<Record<string, FakeAnswer>> = {
    "/scan": answers.scan ?? answer(200, report()),
    "/blockhash": answers.blockhash ?? answer(200, { blockhash: ZERO_HASH }),
    "/permissions": answers.permissions ?? answer(200, { delegates: [] }),
  };
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", async (url: string, { body }: RequestInit) => {
    asked.push({ url, body });
    const route = routes[url.slice(url.lastIndexOf("/"))];
    if (!route) throw new Error(`nothing answers ${url}`);
    return route();
  });
  vi.stubGlobal("scrollTo", vi.fn());
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const services = renderPage(<CheckupPage />);
  announceWallets(...wallets);
  return { asked, ...services };
}

export type SendingWallet = StandardWallet & {
  readonly sent: { readonly transaction: Uint8Array; readonly options: unknown }[];
};

export type WalletStage = {
  readonly name?: string;
  readonly address?: string;
  readonly refuses?: string | null;
  readonly refusesAfter?: number;
  readonly canSend?: boolean;
};

export function sendingWallet(stage: WalletStage = {}): SendingWallet {
  const { name = "Testwallet", address = OWNER, refuses = null } = stage;
  const { refusesAfter = 0, canSend = true } = stage;
  const sent: SendingWallet["sent"] = [];
  const { features } = fakeWallet({ name });
  const connect = async () => ({ accounts: [{ address }] });
  const signAndSendTransaction: NonNullable<
    StandardWallet["features"]["solana:signAndSendTransaction"]
  >["signAndSendTransaction"] = async ({ transaction, options }) => {
    sent.push({ transaction, options });
    if (refuses !== null && sent.length > refusesAfter) throw new Error(refuses);
    return [{ signature: new Uint8Array(64).fill(sent.length) }];
  };
  const sending = { "solana:signAndSendTransaction": { signAndSendTransaction } };
  const base = { ...features, "standard:connect": { connect } };
  return { name, sent, features: canSend ? { ...base, ...sending } : base };
}

export const box = () => screen.getByRole("textbox", { name: "Solana address" });

export const button = (name: string | RegExp) => screen.getByRole("button", { name });

export async function check(typed: string = OWNER): Promise<void> {
  await userEvent.clear(box());
  if (typed) await userEvent.type(box(), typed);
  await userEvent.click(button("Check"));
}
