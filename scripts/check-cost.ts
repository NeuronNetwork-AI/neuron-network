/**
 * Compute the check's two steps use, measured on a local validator: one SOL payment, one token
 * payment and twelve token payments, from wallets with 0, 1 and 32 contacts, without a record
 * and with one (empty, and full: 64 addresses).
 *
 *   ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 ANCHOR_WALLET=~/.config/solana/id.json \
 *     npx ts-node scripts/check-cost.ts
 */
import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import {
  createAccount,
  createAssociatedTokenAccount,
  createMint,
  createTransferInstruction,
  mintTo,
} from "@solana/spl-token";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { NeuronCheck } from "../target/types/neuron_check";
import { recordPda, rulesPda, withCheck } from "../packages/sdk/src";

const env = anchor.AnchorProvider.env();
const provider = new anchor.AnchorProvider(
  new anchor.web3.Connection(env.connection.rpcEndpoint, "confirmed"),
  env.wallet,
  { commitment: "confirmed", preflightCommitment: "confirmed" }
);
anchor.setProvider(provider);
const program = anchor.workspace.neuronCheck as Program<NeuronCheck>;
const connection = provider.connection;
const payer = (provider.wallet as anchor.Wallet).payer;
const sol = (n: number) => Math.round(n * LAMPORTS_PER_SOL);

/** The compute units `begin` and `end` used, from the transaction's logs. */
async function checkUnits(ixs: TransactionInstruction[], signers: Keypair[]) {
  const tx = new Transaction().add(...ixs);
  const signature = await provider.sendAndConfirm(tx, signers);
  const got = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  const id = program.programId.toBase58();
  let units = 0;
  for (const line of got!.meta!.logMessages!) {
    const m = line.match(/^Program (\w+) consumed (\d+) of/);
    if (m && m[1] === id) units += Number(m[2]);
  }
  return units;
}

async function main() {
  const mint = await createMint(connection, payer, payer.publicKey, null, 6);
  const wallets = async (contacts: number, record: "none" | "empty" | "full") => {
    const wallet = Keypair.generate();
    await provider.sendAndConfirm(
      new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: wallet.publicKey,
          lamports: sol(3),
        })
      )
    );
    const usd = await createAssociatedTokenAccount(connection, payer, mint, wallet.publicKey);
    await mintTo(connection, payer, mint, usd, payer, 500_000_000);
    const rules = rulesPda(wallet.publicKey, program.programId);
    await program.methods
      .initRules(wallet.publicKey, new BN(604800), new BN(sol(10)))
      .accountsPartial({ wallet: wallet.publicKey, payer: payer.publicKey, rules, systemProgram: SystemProgram.programId })
      .signers([wallet])
      .rpc();
    await program.methods
      .setTokenLimit(mint, new BN(1_000_000_000))
      .accountsPartial({ authority: wallet.publicKey, rules })
      .signers([wallet])
      .rpc();
    for (let have = 0; have < contacts; ) {
      const tx = new Transaction();
      for (let i = 0; i < 16 && have < contacts; i++, have++) {
        tx.add(
          await program.methods
            .addContact(Keypair.generate().publicKey)
            .accountsPartial({ authority: wallet.publicKey, rules })
            .instruction()
        );
      }
      await provider.sendAndConfirm(tx, [wallet]);
    }
    if (record !== "none") {
      await program.methods
        .initRecord(0)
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
    if (record === "full") {
      for (let t = 0; t < 6; t++) {
        const pays = Array.from({ length: 11 }, () =>
          SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: Keypair.generate().publicKey, lamports: sol(0.001) })
        );
        await provider.sendAndConfirm(
          new Transaction().add(...(await withCheck(program, wallet.publicKey, pays))),
          [wallet]
        );
      }
    }
    return { wallet, usd };
  };
  const strangers = async (n: number) => {
    const out: PublicKey[] = [];
    for (let i = 0; i < n; i++) {
      out.push(await createAccount(connection, payer, mint, Keypair.generate().publicKey, Keypair.generate()));
    }
    return out;
  };

  const rows: string[] = [];
  for (const record of ["none", "empty", "full"] as const) {
    for (const contacts of [0, 1, 32]) {
      const w = await wallets(contacts, record);
      const pay = (to: PublicKey) => createTransferInstruction(w.usd, to, w.wallet.publicKey, 1_000_000);
      const solUnits = await checkUnits(
        await withCheck(program, w.wallet.publicKey, [
          SystemProgram.transfer({ fromPubkey: w.wallet.publicKey, toPubkey: Keypair.generate().publicKey, lamports: sol(0.01) }),
        ]),
        [w.wallet]
      );
      const [one] = await strangers(1);
      const tokenUnits = await checkUnits(await withCheck(program, w.wallet.publicKey, [pay(one)]), [w.wallet]);
      const twelve = await strangers(12);
      const twelveUnits = await checkUnits(
        await withCheck(program, w.wallet.publicKey, twelve.map(pay)),
        [w.wallet]
      );
      const row = `record ${record}, ${contacts} contacts: SOL ${solUnits}, token ${tokenUnits}, twelve ${twelveUnits}`;
      console.log(row);
      rows.push(row);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
