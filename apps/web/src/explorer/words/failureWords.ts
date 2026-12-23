import { Missing, RpcError, Unreachable } from "../rpc/errors.ts";
import { num } from "../format/numbers.ts";
import { DEVNET, isLocalUrl, labelFor, LOCAL_ROLLUP, networkName } from "../network/endpoint.ts";
import { code, mono, plain } from "./parts.ts";
import type { Sentence } from "./parts.ts";

export type Offer =
  | {
      readonly kind: "retry" | "devnet" | "home";
      readonly label: string;
      readonly primary: boolean;
    }
  | {
      readonly kind: "block";
      readonly label: string;
      readonly primary: boolean;
      readonly slot: number;
    };

export type FailureWords = {
  readonly headline: Sentence;
  readonly rest: string;
  readonly offers: readonly Offer[];
  readonly tech: Sentence;
};

export type FailurePlace = {
  readonly endpoint: string;
  readonly liveEndpoint: string;
  readonly origin: string;
};

const retry = (primary: boolean): Offer => ({ kind: "retry", label: "Try again", primary });

function toDevnet({ endpoint }: FailurePlace, primary = false): Offer[] {
  if (endpoint === DEVNET) return [];
  return [{ kind: "devnet", label: "Read Solana devnet instead", primary }];
}

function home({ endpoint, liveEndpoint }: FailurePlace): Offer {
  const label = `Back to ${networkName(endpoint, liveEndpoint)}`;
  return { kind: "home", label, primary: false };
}

function nodeHelp({ origin }: FailurePlace): Sentence {
  return [
    plain("To start a "),
    code("neuron-node"),
    plain(": "),
    code("npm run chain:node"),
    plain(". If one is running, check that this page's origin, "),
    mono(origin),
    plain(", is listed in its "),
    code("rpc_cors_origins"),
    plain("."),
  ];
}

const words = (headline: string, rest: string, offers: Offer[], tech: Sentence = []) => ({
  headline: [plain(headline)],
  rest,
  offers,
  tech,
});

function unreachableWords(place: FailurePlace): FailureWords {
  const { endpoint, liveEndpoint } = place;
  if (endpoint === LOCAL_ROLLUP) {
    const offers = [...toDevnet(place, true), retry(false)];
    return words("Neuron Network isn't running on this computer.", "", offers, nodeHelp(place));
  }
  if (endpoint === liveEndpoint) {
    const rest = " The server may be restarting. Try again in a minute.";
    const offers = [retry(true), ...toDevnet(place)];
    return words("The live characters can't be reached right now.", rest, offers);
  }
  if (endpoint === DEVNET) {
    const rest = " It may be busy. Try again in a few seconds.";
    return words("Can't reach Solana's devnet right now.", rest, [retry(true)]);
  }
  const headline = [plain("Can't reach "), mono(labelFor(endpoint, liveEndpoint)), plain(".")];
  const tech = isLocalUrl(endpoint) ? nodeHelp(place) : [];
  return { headline, rest: "", offers: [retry(true), ...toDevnet(place)], tech };
}

function busyWords(place: FailurePlace, status: number): FailureWords {
  const { endpoint, liveEndpoint } = place;
  const headline =
    endpoint === DEVNET
      ? [plain("Solana's devnet is busy.")]
      : [mono(labelFor(endpoint, liveEndpoint)), plain(" is busy.")];
  const rest = " Try again in a few seconds.";
  const tech = [plain(`The server answered HTTP ${status}.`)];
  return { headline, rest, offers: [retry(true), ...toDevnet(place)], tech };
}

function missingWords(place: FailurePlace, { message, offeredBlock }: Missing): FailureWords {
  const block: Offer[] =
    offeredBlock === null
      ? []
      : [
          {
            kind: "block",
            slot: offeredBlock,
            label: `Go to block ${num(offeredBlock)}`,
            primary: true,
          },
        ];
  return words(message, "", [...block, home(place)]);
}

export function failureWords(error: unknown, place: FailurePlace): FailureWords {
  if (error instanceof Unreachable) return unreachableWords(place);
  if (error instanceof RpcError && (error.code === 429 || error.code >= 500)) {
    return busyWords(place, error.code);
  }
  if (error instanceof Missing) return missingWords(place, error);
  const message = error instanceof Error ? error.message || String(error) : String(error);
  return words(message, "", [error instanceof RpcError ? retry(true) : home(place)]);
}
