import { encode } from "../../src/checkup/base58.ts";
import { TOKEN, TOKEN_2022 } from "../../src/checkup/tokenPrograms.ts";

export const OWNER = "So11111111111111111111111111111111111111112";
export const HOSTILE = '<img src=x onerror="alert(1)">';
export const TOKEN_ACCOUNT = "Vote111111111111111111111111111111111111111";
const DRAINER = "SysvarRent111111111111111111111111111111111";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WHEN = 1_782_000_000;

export const addressNumber = (n: number) => encode(new Uint8Array(32).fill(n));

export const EMPTY_REPORT = {
  kind: "wallet",
  address: OWNER,
  owner: "11111111111111111111111111111111",
  history: { read: 66, all: true, from: WHEN - 900_000, to: WHEN },
  losses: [],
  delegates: [],
  closers: [],
  fakes: [],
  fakeCount: 0,
  strangers: 0,
  handovers: [],
  tokens: {},
};

export const delegate = (n: number, changes: object = {}) => ({
  account: addressNumber(n),
  program: n % 2 ? TOKEN : TOKEN_2022,
  mint: USDC,
  delegate: DRAINER,
  allowed: "18446744073709551615",
  balance: "144893935",
  decimals: 6,
  any: true,
  covers: true,
  native: false,
  since: { at: WHEN - 4_000, sig: "given" },
  ...changes,
});

export const DELEGATES = [
  delegate(1),
  delegate(2, { balance: "0", since: null }),
  delegate(3, { any: false, covers: false, allowed: "5000000", mint: addressNumber(40) }),
  delegate(4, { mint: addressNumber(41), decimals: 0, balance: "12000" }),
];

export const CLOSERS = [
  { mint: USDC, closer: DRAINER, native: false, lamports: "2039280" },
  { mint: OWNER, closer: DRAINER, native: true, lamports: "3500000000" },
];

const real = { paid: 2, got: 1, last: WHEN - 500 };

export const fake = (n: number, changes: object = {}) => ({
  imitates: addressNumber(100 + n),
  fake: addressNumber(150 + n),
  ends: "both",
  firstAt: WHEN - n * 1_000,
  times: 1,
  sig: `sig-${n}`,
  dust: { asset: "SOL", amount: "1000", decimals: 9 },
  after: 45,
  real,
  ...changes,
});

export const FAKES = [
  fake(1),
  fake(2, { ends: "start", times: 2, after: 600, real: { paid: 0, got: 3, last: WHEN } }),
  fake(3, { ends: "end", times: 7, after: 40_000, real: { paid: 1, got: 0, last: WHEN } }),
  fake(4, { after: null, dust: { asset: USDC, amount: "0", decimals: 6 }, real: null }),
  fake(5, { imitates: addressNumber(101), after: 900_000 }),
  ...[6, 7, 8, 9].map((n) => fake(n)),
];

export const loss = (n: number, changes: object = {}) => ({
  fake: addressNumber(200 + n),
  imitates: addressNumber(100 + n),
  ends: "both",
  at: WHEN,
  asset: "SOL",
  amount: "12500000000",
  decimals: 9,
  sig: `loss-${n}`,
  dustFirst: true,
  real,
  ...changes,
});

export const handover = (n: number, changes: object = {}) => ({
  type: "owner",
  account: addressNumber(n),
  to: DRAINER,
  time: WHEN,
  sig: "handed",
  mint: addressNumber(n),
  amount: "1",
  decimals: 0,
  mineAgain: false,
  ...changes,
});

export const EVERYTHING = {
  ...EMPTY_REPORT,
  kind: "handed",
  owner: DRAINER,
  history: { read: 500, all: false, from: WHEN - 900_000, to: WHEN },
  losses: [loss(1), loss(2, { dustFirst: false, real: { paid: 0, got: 1, last: WHEN } })],
  delegates: DELEGATES,
  closers: CLOSERS,
  fakes: FAKES,
  fakeCount: 1_200,
  strangers: 11,
  handovers: [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => handover(n, { mineAgain: n === 1 })),
    handover(9, { to: OWNER, mineAgain: true }),
    handover(10, { time: WHEN - 90_000, mineAgain: true }),
    handover(11, { time: WHEN - 90_000, mineAgain: true }),
  ],
  tokens: { [USDC]: { symbol: "USDC", name: "USDC" } },
};
