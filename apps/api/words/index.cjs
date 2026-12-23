"use strict";

// What a question may hold is narrow on purpose. It goes into the model's prompt and onto a
// public page, and the model is small enough to repeat what it's told.

const TEXT_MIN = 3;
const TEXT_MAX = 100;

class TextError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Whole words, after the spelling tricks are undone (see `plain`). The story is a children's
// story on our own site, so this leans strict: swearing and sex, slurs, violence and drugs,
// politics, and anything about money or coins (the characters must never talk up a token).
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
// Found inside a longer word too.
const BLOCKED_STEMS = ["fuck", "nigg", "faggot", "cunt", "rapist", "pedoph", "airdrop", "presale"];

/** Lowercase letters only, with the usual stand-ins put back ("sh1t", "a$$"). */
function plain(text) {
  return text
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t");
}

/** Whether `text` holds something the story won't take (also used on the model's answer). */
function blocked(text) {
  const p = plain(text);
  const words = p.match(/[a-z]+/g) || [];
  if (words.some((w) => BLOCKED_WORDS.has(w) || BLOCKED_STEMS.some((s) => w.includes(s)))) return true;
  // A word spelled out in pieces ("f u c k", "fu ck"): runs of one- and two-letter pieces,
  // joined. Whole words aren't joined, so "music until" stays what it is.
  const spelled = words.map((w) => (w.length <= 2 ? w : " ")).join("").split(" ");
  return spelled.some((w) => BLOCKED_WORDS.has(w) || BLOCKED_STEMS.some((s) => w.includes(s)));
}

/**
 * The question as it will be asked: trimmed, spaces collapsed. Throws a TextError when it's
 * too short or long, uses anything but letters, digits and plain punctuation (no quotes, no
 * links, no symbols a chat template or an address could hide in), or says something blocked.
 */
function cleanText(raw) {
  if (typeof raw !== "string") throw new TextError("text", `Write a question of ${TEXT_MIN} to ${TEXT_MAX} characters.`);
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length < TEXT_MIN || text.length > TEXT_MAX) throw new TextError("text", `Write a question of ${TEXT_MIN} to ${TEXT_MAX} characters.`);
  if (!/^[A-Za-z0-9 .,!?'-]+$/.test(text) || !/[A-Za-z]{2}/.test(text)) throw new TextError("text", "Use letters, numbers and simple punctuation only.");
  // A link ("site.com"), a long number, or a word too long to be one (an address).
  if (/[A-Za-z0-9]\.[A-Za-z0-9]/.test(text) || /\d{5,}/.test(text) || text.split(" ").some((w) => w.length > 20)) throw new TextError("blocked", "That question can't go into the story. Try another one.");
  if (blocked(text)) throw new TextError("blocked", "That question can't go into the story. Try another one.");
  return text;
}

module.exports = { TextError, TEXT_MIN, TEXT_MAX, plain, blocked, cleanText };
