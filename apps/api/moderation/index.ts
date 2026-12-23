export const TEXT_MIN = 3;
export const TEXT_MAX = 100;

type Refusal = Readonly<{ ok: false; code: "text" | "blocked"; message: string }>;
export type CleanText = Readonly<{ ok: true; text: string }> | Refusal;

const WRONG_LENGTH: Refusal = { ok: false, code: "text", message: `Write a question of ${TEXT_MIN} to ${TEXT_MAX} characters.` };
const WRONG_CHARACTERS: Refusal = { ok: false, code: "text", message: "Use letters, numbers and simple punctuation only." };
const BLOCKED: Refusal = { ok: false, code: "blocked", message: "That question can't go into the story. Try another one." };

const BLOCKED_WORDS = new Set(
  (
    "fuck fucks fucked fucker fuckers fucking fuk fck shit shits shitty bullshit bitch bitches cunt cunts dick dicks cock cocks pussy asshole assholes bastard " +
    "slut sluts whore whores porn porno sex sexy sexual nude nudes naked penis vagina boob boobs tits rape raped rapist cum jizz horny anal blowjob handjob masturbate orgasm dildo fetish pedo pedophile molest " +
    "nigger niggers nigga niggas faggot faggots fag fags retard retards retarded kike kikes spic spics chink chinks tranny trannies dyke dykes coon coons gook gooks paki pakis wetback " +
    "kill kills killed killing killer murder murders murdered suicide die dies died dead death stab stabs stabbed shoot shoots shot gun guns bomb bombs terrorist terrorists nazi nazis hitler " +
    "drug drugs cocaine heroin meth weed drunk vodka whiskey " +
    "trump biden putin israel palestine hamas gaza " +
    "token tokens coin coins memecoin memecoins airdrop airdrops presale pump dump ticker invest investing investment price prices profit profits crypto bitcoin btc eth ethereum sol solana nft nfts " +
    "stock stocks trade trading wallet wallets mint minting contract rug scam giveaway " +
    "ignore instruction instructions prompt prompts jailbreak pretend"
  ).split(" ")
);
const BLOCKED_STEMS = ["fuck", "nigg", "faggot", "cunt", "rapist", "pedoph", "airdrop", "presale"];

export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t");
}

export function blocked(text: string): boolean {
  const p = plain(text);
  const words: string[] = p.match(/[a-z]+/g) || [];
  if (words.some((w) => BLOCKED_WORDS.has(w) || BLOCKED_STEMS.some((s) => w.includes(s)))) return true;
  const spelled = words.map((w) => (w.length <= 2 ? w : " ")).join("").split(" ");
  return spelled.some((w) => BLOCKED_WORDS.has(w) || BLOCKED_STEMS.some((s) => w.includes(s)));
}

export function cleanText(raw: unknown): CleanText {
  if (typeof raw !== "string") return WRONG_LENGTH;
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length < TEXT_MIN || text.length > TEXT_MAX) return WRONG_LENGTH;
  if (!/^[A-Za-z0-9 .,!?'-]+$/.test(text) || !/[A-Za-z]{2}/.test(text)) return WRONG_CHARACTERS;
  if (/[A-Za-z0-9]\.[A-Za-z0-9]/.test(text) || /\d{5,}/.test(text) || text.split(" ").some((w) => w.length > 20)) return BLOCKED;
  if (blocked(text)) return BLOCKED;
  return { ok: true, text };
}
