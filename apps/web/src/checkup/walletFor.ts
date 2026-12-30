import { shortAddress } from "../wallet/address.ts";
import { isTouchScreen } from "../wallet/phantomAppLink.ts";
import type { ConnectedWallet, WalletChoice } from "../wallet/wallet.ts";
import type { WalletSession } from "../wallet/WalletSession.ts";
import { said } from "./told.ts";
import type { Tell } from "./told.ts";

async function open(
  session: WalletSession,
  choice: WalletChoice,
  tell: Tell,
): Promise<ConnectedWallet | null> {
  tell(said(`Connecting ${choice.name}…`));
  try {
    return await session.connect(choice);
  } catch {
    tell(said("The wallet didn't connect."));
    return null;
  }
}

export function connectWallet(session: WalletSession, tell: Tell): Promise<ConnectedWallet | null> {
  const choices = session.choices();
  const [only, another] = choices;
  if (!only) {
    tell({ kind: "no-wallet", isTouch: isTouchScreen() });
    return Promise.resolve(null);
  }
  if (!another) return open(session, only, tell);
  return new Promise((resolve) => {
    const onPick = (choice: WalletChoice) => void open(session, choice, tell).then(resolve);
    tell({ kind: "choose", choices, onPick });
  });
}

export async function walletFor(
  session: WalletSession,
  owner: string,
  tell: Tell,
): Promise<ConnectedWallet | null> {
  let wallet = session.current() ?? (await session.resume());
  if (!wallet || wallet.address !== owner) wallet = await connectWallet(session, tell);
  if (!wallet || wallet.address === owner) return wallet;
  const [theirs, mine] = [shortAddress(wallet.address), shortAddress(owner)];
  const why = `Only ${mine} can remove its own permissions, so connect that wallet instead.`;
  tell(said(`The connected wallet is ${theirs}. ${why}`));
  return null;
}
