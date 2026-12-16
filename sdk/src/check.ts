/**
 * Client side of the check (programs/neuron_check).
 *
 * A wallet app puts the check around a transaction before the owner signs it: `begin`
 * first, `end` last. `withCheck` does that for a list of instructions. Both steps are shown
 * every account the instructions in between can change, which is how the program knows
 * which of the wallet's token accounts to watch and which addresses could be paid.
 *
 * A wallet with a record (`init_record`) is also read by the check's judge, which refuses a
 * transaction it asks about (`JudgeAsks`) until the owner confirms: `withCheck(..., {
 * confirmed: true })` sends it with `begin_confirmed`, and the rules' authority signs too when
 * that is a key other than the wallet's.
 */
import { Program } from "@coral-xyz/anchor";
import {
  AccountMeta,
  ComputeBudgetProgram,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import type { NeuronCheck } from "../idl/neuron_check";
import { recordPda, rulesPda } from "./accounts";

/**
 * Compute to add when a transaction sets its own limit, for a check that is shown
 * `accounts` accounts, with or without a record for the judge. Measured on a wallet with 32
 * contacts (scripts/check-cost.ts), the two steps together use about 24,000 units for one SOL
 * payment and 106,000 for twelve token payments, and with a full record 54,000 and 187,000;
 * this leaves room on top. Without a limit of its own a transaction gets 200,000 units for
 * each instruction, the check's two included.
 */
export const checkComputeUnits = (accounts: number, record = false) =>
  30_000 + 8_000 * accounts + (record ? 60_000 + 3_000 * accounts : 0);
const MAX_COMPUTE_UNITS = 1_400_000;

// ComputeBudget's SetComputeUnitLimit: one byte (2), then the units.
const SET_COMPUTE_UNIT_LIMIT = 2;
// ComputeBudget's SetComputeUnitPrice: one byte (3), then the price per unit in millionths
// of a lamport.
const SET_COMPUTE_UNIT_PRICE = 3;
// The compute an instruction gets when the transaction sets no limit of its own (Solana's
// default for a program; its own built-in programs get less).
const DEFAULT_UNITS_PER_INSTRUCTION = 200_000;
// The System program's AdvanceNonceAccount, which a transaction signed ahead of time starts with.
const ADVANCE_NONCE = Buffer.from([4, 0, 0, 0]);

/** Whether an instruction may come before the check: it moves no money. */
function movesNothing(ix: TransactionInstruction): boolean {
  return (
    ix.programId.equals(ComputeBudgetProgram.programId) ||
    (ix.programId.equals(SystemProgram.programId) &&
      Buffer.from(ix.data).equals(ADVANCE_NONCE))
  );
}

/** The accounts both steps of the check are shown: everything `instructions` can change. */
export function checkedAccounts(
  wallet: PublicKey,
  rules: PublicKey,
  instructions: TransactionInstruction[]
): AccountMeta[] {
  const seen = new Set([wallet.toBase58(), rules.toBase58()]);
  const shown: AccountMeta[] = [];
  for (const ix of instructions) {
    for (const key of ix.keys) {
      if (!key.isWritable || seen.has(key.pubkey.toBase58())) continue;
      seen.add(key.pubkey.toBase58());
      shown.push({ pubkey: key.pubkey, isSigner: false, isWritable: false });
    }
  }
  return shown;
}

/**
 * The most priority fee, in lamports, that a transaction of exactly `instructions` can make
 * its fee payer pay: the compute-unit price times the compute-unit limit, rounded up as
 * Solana rounds it. Compute settings apply wherever they sit in a transaction. With no limit
 * set, every instruction is counted at the default a program gets, up to the most a
 * transaction can have.
 */
export function priorityFee(instructions: TransactionInstruction[]): bigint {
  let price = 0n;
  let limit: number | undefined;
  for (const ix of instructions) {
    if (!ix.programId.equals(ComputeBudgetProgram.programId)) continue;
    const data = Buffer.from(ix.data);
    if (data[0] === SET_COMPUTE_UNIT_PRICE && data.length >= 9) {
      const p = data.readBigUInt64LE(1);
      if (p > price) price = p;
    } else if (data[0] === SET_COMPUTE_UNIT_LIMIT && data.length >= 5) {
      limit = Math.max(limit ?? 0, data.readUInt32LE(1));
    }
  }
  const units = Math.min(
    limit ?? DEFAULT_UNITS_PER_INSTRUCTION * instructions.length,
    MAX_COMPUTE_UNITS
  );
  return (price * BigInt(units) + 999_999n) / 1_000_000n;
}

/**
 * `instructions` with the check around them, for `wallet` to sign. Compute settings (and
 * the nonce advance of a transaction signed ahead of time) stay in front; everything else
 * sits between `begin` and `end`. Rules can't change inside a checked transaction, so
 * instructions of the check program itself are refused here, as the program would.
 *
 * Solana takes a transaction's fee even when the check refuses it, so the program can't limit
 * the fee. This does, before signing: a transaction whose priority fee could be more than
 * the SOL the wallet's rules still let leave this period (or more than `maxPriorityFee`
 * lamports, if that's lower) is refused here.
 */
export async function withCheck(
  program: Program<NeuronCheck>,
  wallet: PublicKey,
  instructions: TransactionInstruction[],
  opts: {
    maxPriorityFee?: bigint | number;
    /** Whether the wallet keeps a record for the judge. Looked up when not given. */
    record?: boolean;
    /** The owner confirmed after the judge asked. */
    confirmed?: boolean;
    /** The rules' authority, when it is another key: it signs a confirmed transaction too. */
    authority?: PublicKey;
  } = {}
): Promise<TransactionInstruction[]> {
  const rules = rulesPda(wallet, program.programId);
  const record = recordPda(wallet, program.programId);
  const hasRecord =
    opts.record ??
    (await program.provider.connection.getAccountInfo(record)) !== null;
  if (opts.confirmed && !hasRecord) {
    throw new Error("only a wallet with a record has a judge to confirm past");
  }
  let lead = 0;
  while (lead < instructions.length && movesNothing(instructions[lead])) lead++;
  const body = instructions.slice(lead);
  if (body.some((ix) => ix.programId.equals(program.programId))) {
    throw new Error(
      "a wallet's rules can't change inside a checked transaction"
    );
  }
  if (
    hasRecord &&
    instructions
      .slice(0, lead)
      .some((ix) => ix.programId.equals(SystemProgram.programId))
  ) {
    throw new Error(
      "a wallet with a record can't sign transactions ahead of time (durable nonce)"
    );
  }
  const shown = checkedAccounts(wallet, rules, body);
  // The authority signs a confirmed transaction. Both steps are shown the same accounts.
  if (
    opts.confirmed &&
    opts.authority &&
    !opts.authority.equals(wallet)
  ) {
    shown.push({ pubkey: opts.authority, isSigner: true, isWritable: false });
  }
  // A transaction that set its own compute limit needs room for the check too.
  const head = instructions.slice(0, lead).map((ix) => {
    if (
      !ix.programId.equals(ComputeBudgetProgram.programId) ||
      ix.data[0] !== SET_COMPUTE_UNIT_LIMIT
    ) {
      return ix;
    }
    const units =
      Buffer.from(ix.data).readUInt32LE(1) +
      checkComputeUnits(shown.length, hasRecord);
    return ComputeBudgetProgram.setComputeUnitLimit({
      units: Math.min(units, MAX_COMPUTE_UNITS),
    });
  });

  const accounts = {
    wallet,
    rules,
    instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    // Always the record's address, whether or not the wallet keeps one: the program reads it
    // as a record only if one is there, so a transaction can't leave the judge out.
    record,
  };
  const begin = await (opts.confirmed
    ? program.methods.beginConfirmed()
    : program.methods.begin()
  )
    .accountsStrict(accounts)
    .remainingAccounts(shown)
    .instruction();
  const end = await program.methods
    .end()
    .accountsStrict(accounts)
    .remainingAccounts(shown)
    .instruction();
  const checked = [...head, begin, ...body, end];

  const fee = priorityFee(checked);
  if (fee > 0n) {
    const r = await program.account.walletRules.fetch(rules);
    // A period that has ended starts again with nothing spent.
    const now = Math.floor(Date.now() / 1000);
    const over =
      r.periodSeconds.toNumber() > 0 &&
      now >= r.periodStart.toNumber() + r.periodSeconds.toNumber();
    const limit = BigInt(r.solLimit.toString());
    const spent = over ? 0n : BigInt(r.solSpent.toString());
    let cap = spent < limit ? limit - spent : 0n;
    let by = "this wallet's rules still let leave this period";
    if (
      opts.maxPriorityFee !== undefined &&
      BigInt(opts.maxPriorityFee) < cap
    ) {
      cap = BigInt(opts.maxPriorityFee);
      by = "this app allows";
    }
    if (fee > cap) {
      throw new Error(
        `this transaction's priority fee could be ${fee} lamports, more than the ${cap} ${by}. ` +
          "Solana takes the fee even when the check refuses a transaction, so it isn't wrapped."
      );
    }
  }
  return checked;
}
