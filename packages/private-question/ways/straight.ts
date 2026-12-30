import { post } from "../post.ts";

export type Errand = { readonly name: string; readonly body: object; readonly signal: AbortSignal; readonly tokens?: readonly string[] };
export type Way = (errand: Errand) => Promise<unknown>;

export const PRIVATE = "/feed/private/";

export const straightTo = (site: string): Way => ({ name, ...posting }) => post({ url: `${site}${PRIVATE}${name}`, ...posting });
