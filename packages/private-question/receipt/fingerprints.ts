import type { Bytes } from "../bytes.ts";
import type { PrivateQuestion } from "../question.ts";
import { salted } from "./hashes.ts";

const ENDINGS = { stopped: 0, finished: 1, longest: 2 } as const;

export type Ending = keyof typeof ENDINGS;
export type WholeAnswer = { readonly words: Bytes; readonly ending: Ending; readonly work: Bytes };
export type Asked = { readonly question: PrivateQuestion; readonly sent: Bytes };
export type Fingerprints = { readonly question: Bytes; readonly request: Bytes; readonly answer: Bytes };

export async function fingerprintsOf({ question: { salt, requestId }, sent }: Asked, { words, ending, work }: WholeAnswer): Promise<Fingerprints> {
  return {
    question: await salted(salt, "question", sent),
    request: await salted(salt, "request", requestId),
    answer: await salted(salt, "answer", Uint8Array.of(ENDINGS[ending]), work, words),
  };
}
