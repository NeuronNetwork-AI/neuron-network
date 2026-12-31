declare module "*/site/checkup/detect.js" {
  export type TokenAmount = { amount: string; decimals: number };
  export type AccountKey = string | { pubkey: string; signer?: boolean; writable?: boolean };
  export type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount?: TokenAmount };
  export type InstructionInfo = {
    source?: string;
    destination?: string;
    lamports?: number;
    amount?: string;
    tokenAmount?: TokenAmount;
    mint?: string;
    account?: string;
    owner?: string;
    authority?: string;
    multisigAuthority?: string;
    delegate?: string;
    authorityType?: string;
    newAuthority?: string | null;
  };
  export type Instruction = { program?: string; programId?: string; accounts?: string[]; data?: string; parsed?: string | { type: string; info?: InstructionInfo } };
  export type Transaction = {
    slot: number;
    blockTime: number;
    version?: "legacy" | number;
    meta: { err: unknown; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[]; innerInstructions?: { index: number; instructions: Instruction[] }[] };
    transaction: { signatures: string[]; message: { accountKeys: AccountKey[]; instructions: Instruction[] } };
  };

  export type Amount = { asset: string; amount: bigint; decimals: number | null };
  export type Transfer = Amount & { sig: string; slot: number; time: number; signed: boolean; dir: "in" | "out"; other: string };
  export type Ends = "both" | "start" | "end";
  export type RealAddress = { paid: number; got: number; first: number; last: number; times: number[] };
  export type Attempt = { fake: string; imitates: string; ends: Ends; firstAt: number; times: number; assets: string[]; sig: string; dust: Amount; after: number | null };
  export type Loss = Amount & { fake: string; imitates: string; ends: Ends; at: number; sig: string; dustFirst: boolean };
  export type Poisoning = { real: Map<string, RealAddress>; attempts: Attempt[]; losses: Loss[]; strangers: number };

  export type TokenAccountInfo = {
    mint: string;
    owner: string;
    tokenAmount?: TokenAmount;
    isNative?: boolean;
    delegate?: string | undefined;
    delegatedAmount?: { amount: string };
    closeAuthority?: string | undefined;
  };
  export type AccountData = string[] | { program?: string; parsed: { type: string; info: Partial<TokenAccountInfo> } };
  export type Account = { owner: string; lamports?: number; executable?: boolean; space?: number; data: AccountData };
  export type TokenAccount = { pubkey: string; account: Account & { data: { program?: string; parsed: { type: string; info: TokenAccountInfo } } } };
  export type AccountKind = { kind: "wallet" | "empty" | "handed" | "token-account" | "mint" | "program" | "other"; owner: string | null; wallet?: string };

  type OnAccount = { account: string; program: string; mint: string; balance: string; decimals: number; native: boolean };
  export type OpenApproval = OnAccount & { delegate: string; allowed: string; any: boolean; covers: boolean };
  export type CloseRight = OnAccount & { closer: string; lamports: string | null };
  export type Permissions = { delegates: OpenApproval[]; closers: CloseRight[] };
  export type Handover = { sig: string; slot: number; time: number; type: "owner" | "close" | "wallet" | "approve"; account: string; to: string; mint: string | null; amount: string | null; decimals: number | null };

  const detect: {
    ENDS: number;
    SOL_DUST: bigint;
    STABLE: Readonly<Record<string, string>>;
    SYSTEM: string;
    TOKEN: string;
    TOKEN_2022: string;
    WSOL: string;
    U64_MAX: bigint;
    transfersOf(tx: Transaction | null, wallet: string): Transfer[];
    isDust(transfer: Amount): boolean;
    lookalike(a: string, b: string): Ends | null;
    findPoisoning(transfers: Transfer[]): Poisoning;
    accountKind(value: Account | null | undefined): AccountKind;
    readPermissions(list: TokenAccount[] | null, wallet: string): Permissions;
    handoversOf(tx: Transaction | null, wallet: string): Handover[];
  };
  export default detect;
}

declare module "*/site/checkup/fix.js" {
  export type OwnAccount = { account: string; program: string };

  const fix: {
    TOKEN: string;
    TOKEN_2022: string;
    PER_TRANSACTION: number;
    decode(text: string): Uint8Array;
    encode(bytes: Uint8Array): string;
    isAddress(text: unknown): text is string;
    revokeMessage(owner: string, accounts: OwnAccount[], blockhash: string): Uint8Array;
    revokeTransactions(owner: string, accounts: OwnAccount[], blockhash: string): Uint8Array[];
    readRevokes(tx: Uint8Array): { signer: string; revokes: OwnAccount[] };
  };
  export default fix;
}
