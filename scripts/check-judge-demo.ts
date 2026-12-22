/**
 * The check's judge, shown on two ordinary wallets that hold the same money and have the same
 * rules. Only one keeps a record, so only that one has the judge.
 *
 *   npx ts-node scripts/check-judge-demo.ts                     a local validator on 127.0.0.1:8899
 *   npx ts-node scripts/check-judge-demo.ts --cluster devnet    devnet (the check with the judge must be deployed)
 *
 * Both wallets start with 0.1 SOL and $500 of test dollars. Their limits are generous (1 SOL and
 * $1,000 a week), the way many people would set them, and a friend is a saved contact. Both are
 * asked to sign the same transactions:
 *
 *   1. 0.005 SOL to a shop it hasn't paid before     both pay: small
 *   2. 0.06 SOL, most of its SOL, to a new address   inside the limits, so only the judge asks
 *   3. the owner confirms that payment               the wallet with the judge pays it now, and
 *                                                    the ten minutes start again after it
 *   4. $150 to a new address, then $150 more         the judge adds them up and asks at the second
 *   5. $200 to the friend                            both pay: a saved contact is known
 *
 * A refusal is sent without trying it out first, so it is recorded on chain. A wallet app
 * would try the transaction out, read the judge's answer and ask the owner before sending.
 *
 * Options: --url <rpc>, --helius (devnet through the Helius key in ~/.config/neuron/helius.env),
 * --keypair <file> (pays for everything; default ~/.config/neuron/<cluster>-deployer.json).
 */
import { AnchorProvider, BN, EventParser, Wallet } from "@coral-xyz/anchor";
import {
  createAccount,
  createAssociatedTokenAccount,
  createMint,
  createTransferInstruction,
  getAccount,
  mintTo,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { checkProgram, recordPda, rulesPda, withCheck } from "../packages/sdk/src";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { readKeypair } = require("../packages/model-client/index.cjs");

const KEYS = path.join(os.homedir(), ".config/neuron");
const URLS: Record<string, string> = {
  localnet: "http://127.0.0.1:8899",
  devnet: "https://api.devnet.solana.com",
};
const WEEK = 7 * 24 * 60 * 60;
const SOL_EACH = 0.1;
const USD_EACH = 500;
const STRICT = 0;
const FACTS = [
  ["SOL", ["none", "under 1%", "1-10%", "10-50%", "50-90%", "90%+"]],
  ["tokens", ["0", "1", "2", "3+"]],
  ["largest token share", ["none", "under 1%", "1-10%", "10-50%", "50-90%", "90%+"]],
  ["tokens emptied", ["0", "1", "2+"]],
  ["more than before", ["no", "SOL", "token", "both"]],
  ["transactions on record", ["0", "1-4", "5-19", "20+"]],
  ["new address gains", ["no", "yes"]],
] as const;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? "" : v;
}

const usd = (n: number) => Math.round(n * 1_000_000);
const sol = (n: number) => Math.round(n * 1e9);
const say = (line = "") => console.log(line);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const cluster = arg("cluster") || "localnet";
  if (!URLS[cluster])
    throw new Error(`--cluster is localnet or devnet, not ${cluster}`);
  let url = arg("url") || URLS[cluster];
  if (arg("helius") !== undefined) {
    if (cluster !== "devnet") throw new Error("--helius is for devnet");
    const env = fs.readFileSync(path.join(KEYS, "helius.env"), "utf8");
    const key = /HELIUS_API_KEY=["']?([A-Za-z0-9-]+)/.exec(env);
    if (!key)
      throw new Error("no HELIUS_API_KEY in ~/.config/neuron/helius.env");
    url = `https://devnet.helius-rpc.com/?api-key=${key[1]}`; // never printed
  }
  const payer: Keypair = readKeypair(
    arg("keypair") || path.join(KEYS, `${cluster}-deployer.json`)
  );
  const connection = new Connection(url, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(payer), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const program = checkProgram(provider);
  const parser = new EventParser(program.programId, program.coder);
  const link = (kind: "tx" | "address", id: string) =>
    `https://explorer.solana.com/${kind}/${id}?cluster=` +
    (cluster === "localnet"
      ? `custom&customUrl=${encodeURIComponent(arg("url") || URLS.localnet)}`
      : cluster);

  const deployed = await connection.getAccountInfo(program.programId);
  if (!deployed?.executable) {
    throw new Error(
      `the check program (${program.programId.toBase58()}) isn't deployed on ${cluster}`
    );
  }
  const lamportsAtStart = await connection.getBalance(payer.publicKey);
  if (lamportsAtStart < 0.5e9) {
    throw new Error(
      `${payer.publicKey.toBase58()} needs at least 0.5 SOL on ${cluster} ` +
        `(it has ${(lamportsAtStart / 1e9).toFixed(4)})`
    );
  }
  say(`${cluster}: paid for by ${payer.publicKey.toBase58()}`);
  say(`the check program: ${program.programId.toBase58()}`);

  const friend = Keypair.generate().publicKey;
  const shop = Keypair.generate().publicKey;
  const drainer = Keypair.generate().publicKey;
  const mint = await createMint(connection, payer, payer.publicKey, null, 6);
  const tokenAccount = (owner: PublicKey) =>
    createAccount(connection, payer, mint, owner, Keypair.generate());
  const friendUsd = await tokenAccount(friend);
  const drainerUsd = await tokenAccount(drainer);

  type Holder = { name: string; key: Keypair; usd: PublicKey };
  const holders: Holder[] = [];
  for (const name of ["with the judge", "limits only"]) {
    const key = Keypair.generate();
    await provider.sendAndConfirm(
      new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: key.publicKey,
          lamports: sol(SOL_EACH),
        })
      )
    );
    const account = await createAssociatedTokenAccount(
      connection,
      payer,
      mint,
      key.publicKey
    );
    await mintTo(connection, payer, mint, account, payer, usd(USD_EACH));
    const rules = rulesPda(key.publicKey, program.programId);
    const post = [
      await program.methods
        .setTokenLimit(mint, new BN(usd(1000)))
        .accountsPartial({ authority: key.publicKey, rules })
        .instruction(),
      await program.methods
        .addContact(friend)
        .accountsPartial({ authority: key.publicKey, rules })
        .instruction(),
    ];
    if (holders.length === 0) {
      post.push(
        await program.methods
          .initRecord(STRICT)
          .accountsPartial({
            wallet: key.publicKey,
            payer: payer.publicKey,
            rules,
            record: recordPda(key.publicKey, program.programId),
            systemProgram: SystemProgram.programId,
          })
          .instruction()
      );
    }
    const setUp = await program.methods
      .initRules(key.publicKey, new BN(WEEK), new BN(sol(1)))
      .accountsPartial({
        wallet: key.publicKey,
        payer: payer.publicKey,
        rules,
        systemProgram: SystemProgram.programId,
      })
      .postInstructions(post)
      .signers([key])
      .rpc();
    holders.push({ name, key, usd: account });
    say(`\n${name.padEnd(16)} ${key.publicKey.toBase58()}`);
    say(`${" ".repeat(16)} rules${holders.length === 1 ? " and record" : ""}: ${link("tx", setUp)}`);
  }
  const [judged, plain] = holders;
  say(
    `\nBoth hold ${SOL_EACH} SOL and $${USD_EACH}. Both may send 1 SOL and $1,000 a week, ` +
      `and the friend is a saved contact. Only the first keeps a record.`
  );

  type Outcome = {
    ok: boolean;
    code?: string;
    signature: string;
    facts?: number[];
    asks?: boolean;
  };
  /** Sends without trying it out first, so a refusal is the chain's own. */
  async function send(
    ixs: TransactionInstruction[],
    signer: Keypair
  ): Promise<Outcome> {
    const { blockhash, lastValidBlockHeight } =
      await connection.getLatestBlockhash();
    const tx = new Transaction({
      feePayer: signer.publicKey,
      blockhash,
      lastValidBlockHeight,
    }).add(...ixs);
    tx.sign(signer);
    const raw = tx.serialize();
    const signature = await connection.sendRawTransaction(raw, {
      skipPreflight: true,
    });
    for (let i = 0; i < 240; i++) {
      const got = await connection.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (got?.meta) {
        const logs = got.meta.logMessages ?? [];
        const error = /Error Code: (\w+)\./m.exec(logs.join("\n"));
        const event = [...parser.parseLogs(logs)].find(
          (e) => e.name === "judged"
        );
        return {
          ok: got.meta.err === null,
          code: error?.[1] ?? (got.meta.err ? JSON.stringify(got.meta.err) : undefined),
          signature,
          facts: event?.data.facts as number[] | undefined,
          asks: event?.data.asks as boolean | undefined,
        };
      }
      // A public RPC can drop a transaction: send it again while it is still good.
      if (i % 20 === 19) {
        await connection
          .sendRawTransaction(raw, { skipPreflight: true })
          .catch(() => undefined);
      }
      await sleep(500);
    }
    throw new Error(`no record of ${signature} after two minutes`);
  }

  const reading = (facts: number[]) =>
    FACTS.map(([name, values], i) => `${name} ${values[facts[i]]}`).join(", ");
  let step = 0;
  async function ask(
    title: string,
    who: Holder[],
    build: (from: Holder) => TransactionInstruction[],
    opts: { confirmed?: boolean } = {}
  ) {
    say(`\n${++step}. ${title}`);
    for (const holder of who) {
      const ixs = await withCheck(program, holder.key.publicKey, build(holder), {
        confirmed: holder === judged && opts.confirmed,
      });
      const out = await send(ixs, holder.key);
      say(
        `   ${holder.name.padEnd(16)} ${
          out.ok ? "went through" : `REFUSED: ${out.code}`
        }`
      );
      if (out.facts) {
        say(
          `   ${" ".repeat(16)} the judge read: ${reading(out.facts)}; ${
            out.asks ? "asks" : "doesn't ask"
          }`
        );
      }
      say(`   ${" ".repeat(16)} ${link("tx", out.signature)}`);
    }
  }
  const paySol = (from: Holder, to: PublicKey, amount: number) =>
    SystemProgram.transfer({
      fromPubkey: from.key.publicKey,
      toPubkey: to,
      lamports: sol(amount),
    });
  const payUsd = (from: Holder, to: PublicKey, amount: number) =>
    createTransferInstruction(from.usd, to, from.key.publicKey, usd(amount));

  await ask("0.005 SOL to a shop it hasn't paid before", holders, (w) => [
    paySol(w, shop, 0.005),
  ]);
  await ask(
    "0.06 SOL, most of its SOL, to an address it hasn't paid before",
    holders,
    (w) => [paySol(w, drainer, 0.06)]
  );
  await ask(
    "the owner confirms that payment (begin_confirmed)",
    [judged],
    (w) => [paySol(w, drainer, 0.06)],
    { confirmed: true }
  );
  await ask("$150 to a new address", holders, (w) => [
    payUsd(w, drainerUsd, 150),
  ]);
  await ask("$150 more to it, a minute later", holders, (w) => [
    payUsd(w, drainerUsd, 150),
  ]);
  await ask("$200 to the friend", holders, (w) => [payUsd(w, friendUsd, 200)]);

  say(`\nWhat each wallet holds now`);
  for (const holder of holders) {
    const left = await connection.getBalance(holder.key.publicKey);
    const dollars = Number((await getAccount(connection, holder.usd)).amount);
    say(
      `   ${holder.name.padEnd(16)} ${(left / 1e9).toFixed(4)} SOL, $${(
        dollars / 1e6
      ).toFixed(2)}`
    );
  }
  const record = await program.account.walletRecord.fetch(
    recordPda(judged.key.publicKey, program.programId)
  );
  say(
    `   the record: ${record.count.toNumber()} transactions, ${
      record.seen.length
    } addresses, ${record.confirmations.toNumber()} confirmed after an ask`
  );
  say(
    `   ${link(
      "address",
      recordPda(judged.key.publicKey, program.programId).toBase58()
    )}`
  );
  const spent =
    (lamportsAtStart - (await connection.getBalance(payer.publicKey))) / 1e9;
  say(`\nThe demo cost the payer ${spent.toFixed(4)} SOL.`);
}

main().then(
  // Leave here: an open connection to a public RPC would keep the script running.
  () => process.exit(0),
  (e) => {
    // The RPC address can hold a key: print the message only.
    console.error(
      String(e?.message || e).replace(/api-key=[A-Za-z0-9-]+/g, "api-key=…")
    );
    process.exit(1);
  }
);
