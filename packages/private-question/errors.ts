export type Refusal =
  | "too-few-machines"
  | "machine-listed-twice"
  | "question-too-long"
  | "unknown-suite"
  | "not-for-this-machine"
  | "damaged"
  | "outside-the-group"
  | "outside-the-pair"
  | "same-machine-twice"
  | "wrong-time"
  | "too-few-services"
  | "services-disagree"
  | "bundle-full"
  | "not-a-receipt"
  | "not-tokens"
  | "another-token-key"
  | "not-kept"
  | "wrong-passphrase"
  | "short-passphrase"
  | "too-long-to-keep";

const MEANING: Record<Refusal, string> = {
  "too-few-machines": "Not enough approved machines hold this model for a private question.",
  "machine-listed-twice": "The list of approved machines names one machine, or one key, twice.",
  "question-too-long": "This conversation is too long to send privately.",
  "unknown-suite": "This question is locked in a way this version doesn't know.",
  "not-for-this-machine": "This question isn't locked for this machine.",
  damaged: "These locked bytes were changed, cut short or put out of order.",
  "outside-the-group": "The answer came from a machine the question wasn't locked for.",
  "outside-the-pair": "This machine isn't one of the two that answer this question.",
  "same-machine-twice": "Both answers came from the same machine.",
  "wrong-time": "The time to sign is too far from this machine's own clock.",
  "too-few-services": "The list of approved machines has to come from two different services, and fewer answered.",
  "services-disagree": "The services that read Solana for you don't show the same approved machines. Nothing was sent.",
  "bundle-full": "This bundle can't hold that many receipts.",
  "not-a-receipt": "This file isn't a receipt, or it was damaged.",
  "not-tokens": "These aren't tokens this site gives out.",
  "another-token-key": "The site's key for tokens isn't the one shown to everybody, so it could use it to recognise you. Nothing was asked.",
  "not-kept": "This file isn't a kept conversation, or it was damaged.",
  "wrong-passphrase": "That passphrase doesn't open this file, or the file was damaged.",
  "short-passphrase": "A passphrase needs at least 12 characters.",
  "too-long-to-keep": "This conversation is too long to keep in one file.",
};

export class PrivateQuestionError extends Error {
  readonly refusal: Refusal;

  constructor(refusal: Refusal, options?: ErrorOptions) {
    super(MEANING[refusal], options);
    this.name = "PrivateQuestionError";
    this.refusal = refusal;
  }
}
