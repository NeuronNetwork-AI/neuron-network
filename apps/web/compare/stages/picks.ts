import type { Page, Route } from "playwright-core";
import type { Answer } from "../scenario.ts";

const PICKS_CALL = "http://127.0.0.1:4174/feed/picks";
const ADDRESS = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

export type Signing = "signs" | "refuses" | "waits";

export type WalletStage = {
  readonly names: readonly string[];
  readonly connects: boolean;
  readonly signing: Signing;
};

export const ONE_WALLET: WalletStage = { names: ["Testwallet"], connects: true, signing: "signs" };

export async function announceWallets(page: Page, stage: WalletStage): Promise<void> {
  await page.evaluate(
    ({ names, connects, signing, address, icon }) => {
      const signMessage = async ({ message }: { message: Uint8Array }) => {
        if (signing === "refuses") throw new Error("User rejected the request");
        if (signing === "waits") await new Promise(() => undefined);
        return [{ signedMessage: message, signature: new Uint8Array([9, 8, 7]) }];
      };
      const connect = async () => {
        if (!connects) throw new Error("User rejected the request");
        return { accounts: [{ address }] };
      };
      const wallets = names.map((name, index) => ({
        name,
        icon: index === 0 ? icon : undefined,
        features: { "standard:connect": { connect }, "solana:signMessage": { signMessage } },
      }));
      const detail = (registry: { register: (...found: object[]) => void }) =>
        registry.register(...wallets);
      window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail }));
    },
    { ...stage, address: ADDRESS, icon: ICON },
  );
}

export type PicksAnswers = {
  readonly deal: readonly (Answer | "never")[];
  readonly prepare: Answer;
  readonly submit: Answer;
};

function answerTo(
  body: string,
  answers: PicksAnswers,
  dealt: number,
): Answer | "never" | undefined {
  if (body.includes('"message"')) return answers.submit;
  if (body.includes('"picks"')) return answers.prepare;
  return answers.deal[Math.min(dealt, answers.deal.length - 1)];
}

export async function answerPicks(page: Page, answers: PicksAnswers): Promise<void> {
  let dealt = 0;
  await page.route(PICKS_CALL, (route: Route) => {
    const body = route.request().postData() ?? "";
    const answer = answerTo(body, answers, dealt);
    if (!body.includes('"message"') && !body.includes('"picks"')) dealt += 1;
    if (!answer || answer === "never") return undefined;
    const headers = { "Access-Control-Allow-Origin": "*" };
    return route.fulfill({ status: answer.status, headers, json: answer.body });
  });
}
