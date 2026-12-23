export const QUESTION_MAX_CHARS = 100;
const QUESTION_MIN_CHARS = 3;
const WORD_MAX_CHARS = 20;
const PIECE_MAX_CHARS = 2;

type Refusal = Readonly<{ ok: false; code: "text" | "blocked"; message: string }>;
type Accepted = Readonly<{ ok: true; text: string }>;
type Outcome = Accepted | Refusal;

const WRONG_LENGTH: Refusal = { ok: false, code: "text", message: `Write a question of ${QUESTION_MIN_CHARS} to ${QUESTION_MAX_CHARS} characters.` };
const WRONG_CHARACTERS: Refusal = { ok: false, code: "text", message: "Use letters, numbers and simple punctuation only." };
const BLOCKED: Refusal = { ok: false, code: "blocked", message: "That question can't go into the story. Try another one." };

const SIMPLE_CHARACTERS = /^[A-Za-z0-9 .,!?'-]+$/;
const TWO_LETTERS = /[A-Za-z]{2}/;
const LINK = /[A-Za-z0-9]\.[A-Za-z0-9]/;
const LONG_NUMBER = /\d{5}/;
const LETTER_RUNS = /[a-z]+/g;
const SPACE_RUNS = /\s+/g;

const BLOCKED_KINDS = {
  swearing: "fuk fck shit shits shitty bullshit bitch bitches dick dicks cock cocks pussy asshole assholes bastard",
  sex: "slut sluts whore whores porn porno sex sexy sexual nude nudes naked penis vagina boob boobs tits rape raped cum jizz horny anal blowjob handjob masturbate orgasm dildo fetish pedo molest",
  slurs: "fag fags retard retards retarded kike kikes spic spics chink chinks tranny trannies dyke dykes coon coons gook gooks paki pakis wetback",
  violence: "kill kills killed killing killer murder murders murdered suicide die dies died dead death stab stabs stabbed shoot shoots shot gun guns bomb bombs terrorist terrorists nazi nazis hitler",
  drugs: "drug drugs cocaine heroin meth weed drunk vodka whiskey",
  politics: "trump biden putin israel palestine hamas gaza",
  coins: "token tokens coin coins memecoin memecoins pump dump ticker invest investing investment price prices profit profits crypto bitcoin btc eth ethereum sol solana nft nfts",
  trading: "stock stocks trade trading wallet wallets mint minting contract rug scam giveaway",
  ordersToTheModel: "ignore instruction instructions prompt prompts jailbreak pretend",
};
const BLOCKED_WORDS = new Set(Object.values(BLOCKED_KINDS).flatMap((words) => words.split(" ")));
const BLOCKED_STEMS = ["fuck", "nigg", "faggot", "cunt", "rapist", "pedoph", "airdrop", "presale"];
const LETTER_FOR_DIGIT = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };

const isBlockedWord = (word: string): boolean => BLOCKED_WORDS.has(word) || BLOCKED_STEMS.some((stem) => word.includes(stem));

const joinPieces = (words: string[]): string[] =>
  words
    .map((word) => (word.length <= PIECE_MAX_CHARS ? word : " "))
    .join("")
    .split(" ");

const mayHoldAddress = (text: string): boolean => LINK.test(text) || LONG_NUMBER.test(text) || text.split(" ").some((word) => word.length > WORD_MAX_CHARS);

export function undisguise(text: string): string {
  return Object.entries(LETTER_FOR_DIGIT).reduce((letters, [digit, letter]) => letters.replaceAll(digit, letter), text.toLowerCase());
}

export function blocked(text: string): boolean {
  const words: string[] = undisguise(text).match(LETTER_RUNS) ?? [];
  return [...words, ...joinPieces(words)].some(isBlockedWord);
}

export function checkQuestion(typed: unknown): Outcome {
  if (typeof typed !== "string") return WRONG_LENGTH;
  const text = typed.replace(SPACE_RUNS, " ").trim();
  if (text.length < QUESTION_MIN_CHARS || text.length > QUESTION_MAX_CHARS) return WRONG_LENGTH;
  if (!SIMPLE_CHARACTERS.test(text) || !TWO_LETTERS.test(text)) return WRONG_CHARACTERS;
  if (mayHoldAddress(text) || blocked(text)) return BLOCKED;
  return { ok: true, text };
}
