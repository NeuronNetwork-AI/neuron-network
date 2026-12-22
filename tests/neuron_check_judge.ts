import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import {
  createAccount,
  createAssociatedTokenAccount,
  createMint,
  createTransferInstruction,
  getAccount,
  mintTo,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Keypair,
  LAMPORTS_PER_SOL,
  NONCE_ACCOUNT_LENGTH,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { expect } from "chai";
import { NeuronCheck } from "../target/types/neuron_check";
import { checkedAccounts, recordPda, rulesPda, withCheck } from "../packages/sdk/src";
import { confirmedProvider, expectError } from "./helpers";

const usd = (n: number) => Math.round(n * 1_000_000);
const sol = (n: number) => Math.round(n * LAMPORTS_PER_SOL);
const WEEK = 7 * 24 * 60 * 60;
const STRICT = 0;
const FEWER_ASKS = 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The judge inside the check: a wallet that keeps a record is asked before a transaction that
 * sends half or more of its SOL or of a token to an address new to it (or, in the
 * fewer-asks mode, whatever the transfer judge's table asks about). Asked means refused
 * until the owner confirms. The ten minutes an address takes to become known are tested
 * only with NEURON_CHECK_SLOW=1.
 */
describe("neuron_check: the judge", () => {
  const provider = confirmedProvider();
  const program = anchor.workspace.neuronCheck as Program<NeuronCheck>;
  const connection = provider.connection;
  const payer = (provider.wallet as anchor.Wallet).payer;
  const parser = new anchor.EventParser(program.programId, program.coder);

  const friend = Keypair.generate(); // a saved contact
  let mint: PublicKey; // test dollars
  let friendUsd: PublicKey;

  type Outcome = { err: unknown; logs: string[]; units: number };

  /** Sends without trying the transaction out first, so a refusal is the chain's own. */
  async function run(
    ixs: TransactionInstruction[],
    signers: Keypair[]
  ): Promise<Outcome> {
    const { blockhash, lastValidBlockHeight } =
      await connection.getLatestBlockhash();
    const tx = new Transaction({
      feePayer: signers[0].publicKey,
      blockhash,
      lastValidBlockHeight,
    }).add(...ixs);
    tx.sign(...signers);
    const signature = await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: true,
    });
    for (let i = 0; i < 300; i++) {
      const got = await connection.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (got?.meta) {
        return {
          err: got.meta.err,
          logs: got.meta.logMessages ?? [],
          units: got.meta.computeUnitsConsumed ?? 0,
        };
      }
      await sleep(200);
    }
    throw new Error(`no record of ${signature}`);
  }

  async function passes(ixs: TransactionInstruction[], signers: Keypair[]) {
    const out = await run(ixs, signers);
    expect(out.err, out.logs.join("\n")).to.equal(null);
    return out;
  }

  async function refused(
    ixs: TransactionInstruction[],
    signers: Keypair[],
    code: string
  ) {
    const out = await run(ixs, signers);
    expect(out.err, "the transaction went through").to.not.equal(null);
    expect(out.logs.join("\n")).to.include(`Error Code: ${code}.`);
    return out;
  }

  /** The judge's reading of a transaction, from its logs (written before a refusal too). */
  function judged(out: Outcome) {
    const e = [...parser.parseLogs(out.logs)].find((e) => e.name === "judged");
    expect(e, "no judged event").to.not.equal(undefined);
    return e!.data as {
      facts: number[];
      mode: number;
      asks: boolean;
      confirmed: boolean;
      gainers: number;
      newGainers: number;
    };
  }

  const lamports = (key: PublicKey) => connection.getBalance(key, "confirmed");
  const tokens = async (account: PublicKey) =>
    Number((await getAccount(connection, account, "confirmed")).amount);
  const recordOf = (wallet: PublicKey) =>
    program.account.walletRecord.fetch(recordPda(wallet, program.programId));

  type Judged = { wallet: Keypair; authority: Keypair; usd: PublicKey };

  /**
   * A wallet with 3 SOL and $500, limits high enough to stay out of the judge's way (10 SOL
   * and $1,000 a week), `friend` as a saved contact, and a record in `mode`.
   */
  async function newWallet(
    opts: { authority?: Keypair; mode?: number; record?: boolean } = {}
  ): Promise<Judged> {
    const wallet = Keypair.generate();
    const authority = opts.authority ?? wallet;
    await provider.sendAndConfirm(
      new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: wallet.publicKey,
          lamports: sol(3),
        })
      )
    );
    const usdAccount = await createAssociatedTokenAccount(
      connection,
      payer,
      mint,
      wallet.publicKey
    );
    await mintTo(connection, payer, mint, usdAccount, payer, usd(500));
    const rules = rulesPda(wallet.publicKey, program.programId);
    await program.methods
      .initRules(authority.publicKey, new BN(WEEK), new BN(sol(10)))
      .accountsPartial({
        wallet: wallet.publicKey,
        payer: payer.publicKey,
        rules,
        systemProgram: SystemProgram.programId,
      })
      .signers([wallet])
      .rpc();
    await program.methods
      .setTokenLimit(mint, new BN(usd(1000)))
      .accountsPartial({ authority: authority.publicKey, rules })
      .signers([authority])
      .rpc();
    await program.methods
      .addContact(friend.publicKey)
      .accountsPartial({ authority: authority.publicKey, rules })
      .signers([authority])
      .rpc();
    if (opts.record !== false) {
      await program.methods
        .initRecord(opts.mode ?? STRICT)
        .accountsPartial({
          wallet: wallet.publicKey,
          payer: payer.publicKey,
          rules,
          record: recordPda(wallet.publicKey, program.programId),
          systemProgram: SystemProgram.programId,
        })
        .signers([wallet])
        .rpc();
    }
    return { wallet, authority, usd: usdAccount };
  }

  const checked = (
    w: Judged,
    ixs: TransactionInstruction[],
    opts: Parameters<typeof withCheck>[3] = {}
  ) => withCheck(program, w.wallet.publicKey, ixs, opts);
  const payUsd = (w: Judged, to: PublicKey, dollars: number) =>
    createTransferInstruction(w.usd, to, w.wallet.publicKey, usd(dollars));
  const paySol = (w: Judged, to: PublicKey, amount: number) =>
    SystemProgram.transfer({
      fromPubkey: w.wallet.publicKey,
      toPubkey: to,
      lamports: sol(amount),
    });
  /** A token account of a stranger's, so no account is made in the transaction. */
  const strangerUsd = () =>
    createAccount(
      connection,
      payer,
      mint,
      Keypair.generate().publicKey,
      Keypair.generate()
    );

  before(async () => {
    mint = await createMint(connection, payer, payer.publicKey, null, 6);
    friendUsd = await createAssociatedTokenAccount(
      connection,
      payer,
      mint,
      friend.publicKey
    );
  });

  describe("the record", () => {
    it("the wallet starts one, and only the rules' authority changes or closes it", async () => {
      const safe = Keypair.generate();
      const w = await newWallet({ authority: safe, record: false });
      const rules = rulesPda(w.wallet.publicKey, program.programId);
      const record = recordPda(w.wallet.publicKey, program.programId);
      const init = (mode: number) =>
        program.methods
          .initRecord(mode)
          .accountsPartial({
            wallet: w.wallet.publicKey,
            payer: payer.publicKey,
            rules,
            record,
            systemProgram: SystemProgram.programId,
          })
          .signers([w.wallet])
          .rpc();
      await expectError(init(2), "InvalidMode");
      await init(STRICT);
      let r = await recordOf(w.wallet.publicKey);
      expect(r.wallet.toBase58()).to.equal(w.wallet.publicKey.toBase58());
      expect(r.mode).to.equal(STRICT);
      expect(r.count.toNumber()).to.equal(0);
      const size = (await connection.getAccountInfo(record))!.data.length;
      console.log(
        `      a record: ${size} bytes, ${
          (await connection.getMinimumBalanceForRentExemption(size)) /
          LAMPORTS_PER_SOL
        } SOL deposit`
      );

      const setMode = (key: Keypair, mode: number) =>
        program.methods
          .setRecordMode(mode)
          .accountsPartial({ authority: key.publicKey, rules, record })
          .signers([key])
          .rpc();
      // The wallet's own key can't make the judge ask less.
      await expectError(setMode(w.wallet, FEWER_ASKS), "ConstraintHasOne");
      await expectError(setMode(safe, 7), "InvalidMode");
      await setMode(safe, FEWER_ASKS);
      r = await recordOf(w.wallet.publicKey);
      expect(r.mode).to.equal(FEWER_ASKS);

      await expectError(
        program.methods
          .closeRecord()
          .accountsPartial({
            authority: w.wallet.publicKey,
            rules,
            record,
            recipient: w.wallet.publicKey,
          })
          .signers([w.wallet])
          .rpc(),
        "ConstraintHasOne"
      );
      const before = await lamports(safe.publicKey);
      await program.methods
        .closeRecord()
        .accountsPartial({
          authority: safe.publicKey,
          rules,
          record,
          recipient: safe.publicKey,
        })
        .signers([safe])
        .rpc();
      expect(await lamports(safe.publicKey)).to.be.greaterThan(before);
      expect(await connection.getAccountInfo(record)).to.equal(null);
    });
  });

  describe("what goes through", () => {
    it("a small payment to an address new to the wallet, and it is recorded", async () => {
      const w = await newWallet();
      const stranger = Keypair.generate().publicKey;
      const out = await passes(
        await checked(w, [paySol(w, stranger, 0.1)]),
        [w.wallet]
      );
      console.log(
        `      a checked payment with the judge: ${out.units} compute units in all`
      );
      const j = judged(out);
      // 0.1 of 3 SOL is 1-10%, more than the empty record has seen, and the address is new.
      expect(j.facts).to.deep.equal([2, 0, 0, 0, 1, 0, 1]);
      expect(j.asks).to.equal(false);
      expect([j.gainers, j.newGainers]).to.deep.equal([1, 1]);

      const r = await recordOf(w.wallet.publicKey);
      expect(r.count.toNumber()).to.equal(1);
      expect(r.open).to.equal(false);
      expect(r.before).to.have.length(0);
      expect(r.moved[0]).to.equal(0x80 | 2);
      expect(r.seen.map((s) => s.address.toBase58())).to.deep.equal([
        stranger.toBase58(),
      ]);
      expect(r.windowSolOut.toNumber()).to.equal(sol(0.1));
    });

    it("half the wallet to a saved contact", async () => {
      const w = await newWallet();
      const out = await passes(
        await checked(w, [paySol(w, friend.publicKey, 1.6)]),
        [w.wallet]
      );
      const j = judged(out);
      expect(j.facts[0]).to.equal(4); // 50-90% of the SOL
      expect([j.gainers, j.newGainers, j.asks]).to.deep.equal([1, 0, false]);
    });

    it("money coming in", async () => {
      const w = await newWallet();
      const out = await passes(
        await checked(w, [
          SystemProgram.transfer({
            fromPubkey: payer.publicKey,
            toPubkey: w.wallet.publicKey,
            lamports: sol(1),
          }),
        ]),
        [w.wallet, payer]
      );
      const j = judged(out);
      expect(j.facts.slice(0, 4)).to.deep.equal([0, 0, 0, 0]);
      expect(j.asks).to.equal(false);
    });
  });

  describe("what it asks about", () => {
    it("half the SOL to a new address: refused until the owner confirms", async () => {
      const w = await newWallet();
      const drainer = Keypair.generate().publicKey;
      const before = await lamports(w.wallet.publicKey);

      const out = await refused(
        await checked(w, [paySol(w, drainer, 1.6)]),
        [w.wallet],
        "JudgeAsks"
      );
      // The judge's reading is in the logs, for a wallet app to show.
      const j = judged(out);
      expect(j.facts).to.deep.equal([4, 0, 0, 0, 1, 0, 1]);
      expect([j.asks, j.confirmed]).to.deep.equal([true, false]);
      // Only the fee left, and nothing was recorded.
      expect(before - (await lamports(w.wallet.publicKey))).to.equal(5000);
      expect(await lamports(drainer)).to.equal(0);
      expect((await recordOf(w.wallet.publicKey)).count.toNumber()).to.equal(0);

      // The owner confirms.
      const ok = await passes(
        await checked(w, [paySol(w, drainer, 1.6)], { confirmed: true }),
        [w.wallet]
      );
      expect(judged(ok).confirmed).to.equal(true);
      expect(await lamports(drainer)).to.equal(sol(1.6));
      const r = await recordOf(w.wallet.publicKey);
      expect([r.count.toNumber(), r.confirmations.toNumber()]).to.deep.equal([
        1, 1,
      ]);
      expect(r.confirmed).to.equal(false);

      // What the owner confirmed doesn't count against the next payments: the ten minutes
      // start again after it.
      const next = await passes(
        await checked(w, [payUsd(w, await strangerUsd(), 100)]),
        [w.wallet]
      );
      expect(judged(next).facts.slice(0, 3)).to.deep.equal([0, 1, 3]);
      expect(judged(next).asks).to.equal(false);
    });

    it("a confirmation needs the rules' authority when that is a second key", async () => {
      const safe = Keypair.generate();
      const w = await newWallet({ authority: safe });
      const drainer = Keypair.generate().publicKey;
      // The wallet's key alone: someone who has it can't confirm past the judge.
      await refused(
        await checked(w, [paySol(w, drainer, 1.6)], { confirmed: true }),
        [w.wallet],
        "NotAuthority"
      );
      await passes(
        await checked(w, [paySol(w, drainer, 1.6)], {
          confirmed: true,
          authority: safe.publicKey,
        }),
        [w.wallet, safe]
      );
      expect(await lamports(drainer)).to.equal(sol(1.6));
      // A wallet without a record has nothing to confirm past.
      const plain = await newWallet({ record: false });
      let thrown = "";
      await checked(plain, [paySol(plain, drainer, 0.1)], {
        confirmed: true,
      }).catch((e) => (thrown = String(e)));
      expect(thrown).to.include("record");
      const rules = rulesPda(plain.wallet.publicKey, program.programId);
      const accounts = {
        wallet: plain.wallet.publicKey,
        rules,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        record: recordPda(plain.wallet.publicKey, program.programId),
      };
      const pay = paySol(plain, drainer, 0.1);
      const shown = checkedAccounts(plain.wallet.publicKey, rules, [pay]);
      await refused(
        [
          await program.methods
            .beginConfirmed()
            .accountsStrict(accounts)
            .remainingAccounts(shown)
            .instruction(),
          pay,
          await program.methods
            .end()
            .accountsStrict(accounts)
            .remainingAccounts(shown)
            .instruction(),
        ],
        [plain.wallet],
        "NoRecord"
      );
    });

    it("a drain split into smaller transactions within ten minutes", async () => {
      const w = await newWallet();
      const drainer = Keypair.generate().publicKey;
      // 30%, then 30% more: neither is half, together they are.
      const first = await passes(
        await checked(w, [paySol(w, drainer, 0.9)]),
        [w.wallet]
      );
      expect(judged(first).facts[0]).to.equal(3);
      const out = await refused(
        await checked(w, [paySol(w, drainer, 0.9)]),
        [w.wallet],
        "JudgeAsks"
      );
      // Paid a moment ago isn't known: the drainer stays new for ten minutes.
      const j = judged(out);
      expect([j.facts[0], j.facts[6]]).to.deep.equal([4, 1]);
      expect(await lamports(drainer)).to.equal(sol(0.9));
    });

    it("more than half of a token to a new address", async () => {
      const w = await newWallet();
      const drainerUsd = await strangerUsd();
      const out = await refused(
        await checked(w, [payUsd(w, drainerUsd, 300)]),
        [w.wallet],
        "JudgeAsks"
      );
      // No SOL left, one token, 50-90% of it, more than before, new.
      expect(judged(out).facts).to.deep.equal([0, 1, 4, 0, 2, 0, 1]);
      expect(await tokens(w.usd)).to.equal(usd(500));
      // Emptying it to a new token account, made in the same transaction.
      const drainer = Keypair.generate().publicKey;
      const ata = anchor.utils.token.associatedAddress({
        mint,
        owner: drainer,
      });
      const make = new TransactionInstruction({
        programId: anchor.utils.token.ASSOCIATED_PROGRAM_ID,
        keys: [
          { pubkey: w.wallet.publicKey, isSigner: true, isWritable: true },
          { pubkey: ata, isSigner: false, isWritable: true },
          { pubkey: drainer, isSigner: false, isWritable: false },
          { pubkey: mint, isSigner: false, isWritable: false },
          {
            pubkey: SystemProgram.programId,
            isSigner: false,
            isWritable: false,
          },
          {
            pubkey: anchor.utils.token.TOKEN_PROGRAM_ID,
            isSigner: false,
            isWritable: false,
          },
        ],
        data: Buffer.alloc(0),
      });
      const all = await refused(
        await checked(w, [make, payUsd(w, ata, 500)]),
        [w.wallet],
        "JudgeAsks"
      );
      // The new account's deposit is under 1% of the SOL; all of the token, emptied.
      expect(judged(all).facts).to.deep.equal([1, 1, 5, 1, 3, 0, 1]);
    });

    it("fewer asks: the judge's table lets through some of what the strict answers ask about", async () => {
      const w = await newWallet({ mode: FEWER_ASKS });
      const drainerUsd = await strangerUsd();
      // The same token payment the strict answers refused above.
      const out = await passes(
        await checked(w, [payUsd(w, drainerUsd, 300)]),
        [w.wallet]
      );
      const j = judged(out);
      expect(j.facts).to.deep.equal([0, 1, 4, 0, 2, 0, 1]);
      expect([j.mode, j.asks]).to.deep.equal([FEWER_ASKS, false]);
      // Half the SOL to a new address is still asked about.
      await refused(
        await checked(w, [paySol(w, Keypair.generate().publicKey, 1.6)]),
        [w.wallet],
        "JudgeAsks"
      );
    });

    (process.env.NEURON_CHECK_SLOW ? it : it.skip)(
      "an address paid more than ten minutes ago is known (waits 10.5 minutes)",
      async () => {
        const w = await newWallet();
        const shop = Keypair.generate().publicKey;
        await passes(await checked(w, [paySol(w, shop, 0.05)]), [w.wallet]);
        // Paid a moment ago: not known yet.
        await refused(
          await checked(w, [paySol(w, shop, 1.6)]),
          [w.wallet],
          "JudgeAsks"
        );
        await sleep(630_000);
        const out = await passes(
          await checked(w, [paySol(w, shop, 1.6)]),
          [w.wallet]
        );
        const j = judged(out);
        expect([j.facts[0], j.facts[6], j.newGainers]).to.deep.equal([4, 0, 0]);
        // A new address still is new.
        await refused(
          await checked(w, [paySol(w, Keypair.generate().publicKey, 0.8)]),
          [w.wallet],
          "JudgeAsks"
        );
      }
    );
  });

  describe("the judge can't be left out", () => {
    const frame = async (
      w: Judged,
      body: TransactionInstruction[],
      opts: {
        record?: PublicKey;
        beginShown?: (s: anchor.web3.AccountMeta[]) => anchor.web3.AccountMeta[];
        endShown?: (s: anchor.web3.AccountMeta[]) => anchor.web3.AccountMeta[];
      } = {}
    ) => {
      const rules = rulesPda(w.wallet.publicKey, program.programId);
      const accounts = {
        wallet: w.wallet.publicKey,
        rules,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        record: opts.record ?? recordPda(w.wallet.publicKey, program.programId),
      };
      const shown = checkedAccounts(w.wallet.publicKey, rules, body);
      const begin = await program.methods
        .begin()
        .accountsStrict(accounts)
        .remainingAccounts((opts.beginShown ?? ((s) => s))(shown))
        .instruction();
      const end = await program.methods
        .end()
        .accountsStrict(accounts)
        .remainingAccounts((opts.endShown ?? ((s) => s))(shown))
        .instruction();
      return { begin, end };
    };

    it("a transaction can't name something else in place of the record", async () => {
      const w = await newWallet();
      const pay = paySol(w, Keypair.generate().publicKey, 1.6);
      // Anchor's way of leaving out an account, and another wallet's record.
      for (const record of [
        program.programId,
        recordPda(Keypair.generate().publicKey, program.programId),
      ]) {
        const { begin, end } = await frame(w, [pay], { record });
        await refused([begin, pay, end], [w.wallet], "ConstraintSeeds");
      }
    });

    it("a transaction signed ahead of time", async () => {
      const w = await newWallet();
      const nonce = Keypair.generate();
      await provider.sendAndConfirm(
        new Transaction().add(
          SystemProgram.createNonceAccount({
            fromPubkey: payer.publicKey,
            noncePubkey: nonce.publicKey,
            authorizedPubkey: w.wallet.publicKey,
            lamports: await connection.getMinimumBalanceForRentExemption(
              NONCE_ACCOUNT_LENGTH
            ),
          })
        ),
        [nonce]
      );
      const advance = SystemProgram.nonceAdvance({
        noncePubkey: nonce.publicKey,
        authorizedPubkey: w.wallet.publicKey,
      });
      const pay = paySol(w, Keypair.generate().publicKey, 0.1);
      // The helper won't build it.
      let thrown = "";
      await checked(w, [advance, pay]).catch((e) => (thrown = String(e)));
      expect(thrown).to.include("ahead of time");
      // Built by hand, the program refuses it: a drainer could send such transactions hours
      // apart, past the ten minutes the judge adds up.
      const { begin, end } = await frame(w, [pay]);
      await refused([advance, begin, pay, end], [w.wallet], "NonceWithRecord");
      // A wallet without a record may still sign ahead of time.
      const plain = await newWallet({ record: false });
      const plainNonce = Keypair.generate();
      await provider.sendAndConfirm(
        new Transaction().add(
          SystemProgram.createNonceAccount({
            fromPubkey: payer.publicKey,
            noncePubkey: plainNonce.publicKey,
            authorizedPubkey: plain.wallet.publicKey,
            lamports: await connection.getMinimumBalanceForRentExemption(
              NONCE_ACCOUNT_LENGTH
            ),
          })
        ),
        [plainNonce]
      );
      await passes(
        await checked(plain, [
          SystemProgram.nonceAdvance({
            noncePubkey: plainNonce.publicKey,
            authorizedPubkey: plain.wallet.publicKey,
          }),
          paySol(plain, Keypair.generate().publicKey, 0.1),
        ]),
        [plain.wallet]
      );
    });

    it("both steps have to be shown the same accounts", async () => {
      const w = await newWallet();
      const body = [
        paySol(w, Keypair.generate().publicKey, 1.6),
        payUsd(w, friendUsd, 1),
      ];
      // The same accounts in another order: the gains would be read against the wrong ones.
      const { begin, end } = await frame(w, body, {
        endShown: (s) => [...s].reverse(),
      });
      await refused([begin, ...body, end], [w.wallet], "ShownChanged");
    });
  });

  describe("compute", () => {
    it("a busy transaction fits in the compute the helper adds", async () => {
      const w = await newWallet();
      const rules = rulesPda(w.wallet.publicKey, program.programId);
      // As many contacts as the rules hold.
      for (let have = 1; have < 32; ) {
        const tx = new Transaction();
        for (let i = 0; i < 16 && have < 32; i++, have++) {
          tx.add(
            await program.methods
              .addContact(Keypair.generate().publicKey)
              .accountsPartial({ authority: w.wallet.publicKey, rules })
              .instruction()
          );
        }
        await provider.sendAndConfirm(tx, [w.wallet]);
      }
      // A full record: 66 addresses paid, in six transactions.
      for (let t = 0; t < 6; t++) {
        const pays = Array.from({ length: 11 }, () =>
          paySol(w, Keypair.generate().publicKey, 0.001)
        );
        await passes(await checked(w, pays), [w.wallet]);
      }
      const r = await recordOf(w.wallet.publicKey);
      expect([r.count.toNumber(), r.seen.length]).to.deep.equal([6, 64]);

      // Twelve payments to twelve strangers, with only the compute those need.
      const strangers: PublicKey[] = [];
      for (let i = 0; i < 12; i++) strangers.push(await strangerUsd());
      const out = await passes(
        await checked(w, [
          ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }),
          ...strangers.map((to) => payUsd(w, to, 1)),
        ]),
        [w.wallet]
      );
      console.log(
        `      twelve checked payments, 32 contacts, a full record: ${out.units} compute units in all`
      );
      expect(judged(out).newGainers).to.equal(12);
      expect(await tokens(w.usd)).to.equal(usd(488));
    });
  });
});
