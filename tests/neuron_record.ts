import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { expect } from "chai";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { NeuronRecord } from "../target/types/neuron_record";
import { confirmedProvider, eventsOf, expectError } from "./helpers";

// The story's driver: what it sends is tested here against the program itself.
const { pages } = require("../apps/terminal/story/index.cjs");
const { readBack } = require("../apps/terminal/scripts/pages-check.cjs");
const { Transcript } = require("../apps/terminal/record/index.cjs");

const h = (s: string): Buffer => createHash("sha256").update(s).digest();
const ZERO = Buffer.alloc(32);
const CHUNK = 900;

type Header = {
  index: number;
  firstEntry: number;
  lastEntry: number;
  prevRecordHead: Buffer;
  recordHead: Buffer;
  firstTurn: number;
  lastTurn: number;
  lines: number;
  chainSlot: number;
  fromTs: number;
  toTs: number;
  textLen: number;
};

describe("neuron_record", () => {
  const provider = confirmedProvider();
  const program = anchor.workspace.neuronRecord as Program<NeuronRecord>;
  const admin = (provider.wallet as anchor.Wallet).payer;
  const stranger = Keypair.generate();
  // Away from the driver's own record (id 1).
  let nextId = 1000;
  const BPF_UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const programData = PublicKey.findProgramAddressSync([program.programId.toBuffer()], BPF_UPGRADEABLE_LOADER)[0];

  const initialize = (id: number, signer: Keypair, recorder: PublicKey) =>
    program.methods
      .initialize(new BN(id), recorder)
      .accountsPartial({
        admin: signer.publicKey,
        record: pages.recordPda(id, program.programId),
        program: program.programId,
        programData,
        systemProgram: SystemProgram.programId,
      })
      .signers(signer === admin ? [] : [signer])
      .rpc();

  async function newRecord() {
    const id = nextId++;
    const recorder = Keypair.generate();
    const record: PublicKey = pages.recordPda(id, program.programId);
    await initialize(id, admin, recorder.publicKey);
    return { id, recorder, record };
  }

  /** A header as the program takes it. */
  const wire = (x: Header) => ({
    index: new BN(x.index),
    firstEntry: new BN(x.firstEntry),
    lastEntry: new BN(x.lastEntry),
    prevRecordHead: Array.from(x.prevRecordHead),
    recordHead: Array.from(x.recordHead),
    firstTurn: new BN(x.firstTurn),
    lastTurn: new BN(x.lastTurn),
    lines: x.lines,
    chainSlot: new BN(x.chainSlot),
    fromTs: new BN(x.fromTs),
    toTs: new BN(x.toTs),
    textLen: x.textLen,
  });

  /** Page `index` over ten entries, carrying on from `prev` (the page before, if any). */
  const header = (index: number, text: Buffer, prev?: Header): Header => ({
    index,
    firstEntry: prev ? prev.lastEntry + 1 : 0,
    lastEntry: (prev ? prev.lastEntry + 1 : 0) + 9,
    prevRecordHead: prev ? prev.recordHead : ZERO,
    recordHead: h(`file up to page ${index}`),
    firstTurn: 97_931 + index * 8,
    lastTurn: 97_938 + index * 8,
    lines: 8,
    chainSlot: 2_107_883 + index * 500,
    fromTs: 1_796_000_000 + index * 3600,
    toTs: 1_796_003_599 + index * 3600,
    textLen: text.length,
  });

  const story = (bytes: number, seed = 0): Buffer => Buffer.from(Array.from({ length: bytes }, (_, i) => 32 + ((i * 7 + seed) % 90)));

  const by = (r: { record: PublicKey }, signer: Keypair) => ({ recorder: signer.publicKey, record: r.record });
  const open = (r: { record: PublicKey }, signer: Keypair, x: Header) =>
    program.methods.openPage(wire(x)).accountsPartial(by(r, signer)).signers([signer]).rpc();
  const write = (r: { record: PublicKey }, signer: Keypair, index: number, offset: number, bytes: Buffer) =>
    program.methods.writeText(new BN(index), offset, bytes).accountsPartial(by(r, signer)).signers([signer]).rpc();
  const close = (r: { record: PublicKey }, signer: Keypair, index: number) =>
    program.methods.closePage(new BN(index)).accountsPartial(by(r, signer)).signers([signer]).rpc();
  const abandon = (r: { record: PublicKey }, signer: Keypair, index: number) =>
    program.methods.abandonPage(new BN(index)).accountsPartial(by(r, signer)).signers([signer]).rpc();

  /** A whole page, from open to closed. Gives the closing transaction. */
  async function post(r: { record: PublicKey; recorder: Keypair }, x: Header, text: Buffer) {
    await open(r, r.recorder, x);
    for (let at = 0; at < text.length; at += CHUNK) await write(r, r.recorder, x.index, at, text.subarray(at, at + CHUNK));
    return close(r, r.recorder, x.index);
  }

  const state = async (record: PublicKey) => pages.parseRecord((await provider.connection.getAccountInfo(record, "confirmed"))!.data);

  it("starts empty, and only the program's upgrade authority can start one", async () => {
    await provider.connection.confirmTransaction(await provider.connection.requestAirdrop(stranger.publicKey, 2e9), "confirmed");
    await expectError(initialize(nextId, stranger, stranger.publicKey), "NotUpgradeAuthority");

    const r = await newRecord();
    const s = await program.account.storyRecord.fetch(r.record);
    expect(s.admin.toBase58()).to.equal(admin.publicKey.toBase58());
    expect(s.recorder.toBase58()).to.equal(r.recorder.publicKey.toBase58());
    expect(s.id.toNumber()).to.equal(r.id);
    expect(s.pageCount.toNumber()).to.equal(0);
    expect(s.nextEntry.toNumber()).to.equal(0);
    expect(Buffer.from(s.head).equals(ZERO)).to.equal(true);
    expect(s.open).to.equal(false);
    // The driver reads the same account by its offsets.
    const raw = await state(r.record);
    expect(raw.recorder.toBase58()).to.equal(r.recorder.publicKey.toBase58());
    expect([raw.id, raw.pageCount, raw.nextEntry, raw.open]).to.deep.equal([r.id, 0, 0, false]);
    // A story's number can be started once.
    await expectError(initialize(r.id, admin, r.recorder.publicKey), "already in use");
  });

  it("keeps a page's text hash and the chain of pages the way the driver works them out", async () => {
    const r = await newRecord();
    const text0 = story(2_000);
    const page0 = header(0, text0);
    const sig = await post(r, page0, text0);

    const [ev] = (await eventsOf(provider, program, sig)).filter((e) => e.name.toLowerCase() === "pageposted");
    const data = ev.data as any;
    expect(data.header.index.toNumber()).to.equal(0);
    expect(data.header.textLen).to.equal(2_000);
    expect(Buffer.from(data.textHash).equals(pages.textHash(text0))).to.equal(true);
    expect(Buffer.from(data.head).equals(pages.nextHead(ZERO, page0, pages.textHash(text0)))).to.equal(true);

    // A second page, one piece exactly and then one byte more than a piece.
    const text1 = story(CHUNK, 3);
    const page1 = header(1, text1, page0);
    await post(r, page1, text1);
    const text2 = story(CHUNK + 1, 5);
    const page2 = header(2, text2, page1);
    await post(r, page2, text2);

    const s = await state(r.record);
    let head = ZERO;
    for (const [x, t] of [[page0, text0], [page1, text1], [page2, text2]] as [Header, Buffer][]) head = pages.nextHead(head, x, pages.textHash(t));
    expect(s.head.equals(head)).to.equal(true);
    expect([s.pageCount, s.nextEntry, s.textBytes, s.open, s.written]).to.deep.equal([3, 30, 2_000 + CHUNK + CHUNK + 1, false, 0]);
    expect(s.recordHead.equals(page2.recordHead)).to.equal(true);
    expect(s.last).to.deep.equal(page2);
    expect(s.lastTextHash.equals(pages.textHash(text2))).to.equal(true);
    expect(s.lastPostedAt).to.be.greaterThan(1_700_000_000);
    // The recorder only signs; the wallet that sent the transactions paid.
    expect(await provider.connection.getBalance(r.recorder.publicKey)).to.equal(0);
  });

  it("takes a page only if it carries on from the last one", async () => {
    const r = await newRecord();
    const text = story(300);
    const page0 = header(0, text);

    await expectError(open(r, r.recorder, { ...page0, index: 1 }), "WrongPage");
    await expectError(open(r, r.recorder, { ...page0, firstEntry: 1, lastEntry: 10 }), "WrongEntry");
    await expectError(open(r, r.recorder, { ...page0, prevRecordHead: h("another file") }), "WrongRecordHead");
    await expectError(open(r, r.recorder, { ...page0, textLen: 0 }), "BadTextLength");
    await expectError(open(r, r.recorder, { ...page0, textLen: (1 << 20) + 1 }), "BadTextLength");
    await expectError(open(r, stranger, page0), "ConstraintHasOne");
    await post(r, page0, text);

    const page1 = header(1, text, page0);
    await expectError(open(r, r.recorder, page0), "WrongPage");
    await expectError(open(r, r.recorder, { ...page1, firstEntry: page0.lastEntry }), "WrongEntry");
    await expectError(open(r, r.recorder, { ...page1, firstEntry: page0.lastEntry + 2, lastEntry: page0.lastEntry + 5 }), "WrongEntry");
    await expectError(open(r, r.recorder, { ...page1, lastEntry: page1.firstEntry - 1 }), "EmptyPage");
    await expectError(open(r, r.recorder, { ...page1, prevRecordHead: ZERO }), "WrongRecordHead");
    // One entry is a page.
    await post(r, { ...page1, lastEntry: page1.firstEntry }, text);
    expect((await state(r.record)).nextEntry).to.equal(page1.firstEntry + 1);
  });

  it("takes a page's text only in order, in whole pieces, and all of it", async () => {
    const r = await newRecord();
    const text = story(2 * CHUNK + 100);
    const page0 = header(0, text);

    await expectError(write(r, r.recorder, 0, 0, text.subarray(0, CHUNK)), "NoOpenPage");
    await expectError(close(r, r.recorder, 0), "NoOpenPage");
    await open(r, r.recorder, page0);
    await expectError(open(r, r.recorder, page0), "PageOpen");

    await expectError(write(r, r.recorder, 1, 0, text.subarray(0, CHUNK)), "WrongPage");
    await expectError(write(r, r.recorder, 0, CHUNK, text.subarray(CHUNK, 2 * CHUNK)), "WrongOffset");
    await expectError(write(r, r.recorder, 0, 0, text.subarray(0, CHUNK - 1)), "WrongChunk");
    await expectError(write(r, r.recorder, 0, 0, text.subarray(0, CHUNK + 1)), "WrongChunk");
    await expectError(write(r, stranger, 0, 0, text.subarray(0, CHUNK)), "ConstraintHasOne");
    await write(r, r.recorder, 0, 0, text.subarray(0, CHUNK));
    // The same piece again is refused: it no longer starts where the text ends.
    await expectError(write(r, r.recorder, 0, 0, text.subarray(0, CHUNK)), "WrongOffset");
    await expectError(close(r, r.recorder, 0), "TextIncomplete");
    await write(r, r.recorder, 0, CHUNK, text.subarray(CHUNK, 2 * CHUNK));
    // The last piece is exactly what is left.
    await expectError(write(r, r.recorder, 0, 2 * CHUNK, text.subarray(2 * CHUNK, 2 * CHUNK + 99)), "WrongChunk");
    await expectError(write(r, r.recorder, 0, 2 * CHUNK, Buffer.concat([text.subarray(2 * CHUNK), Buffer.from("!")])), "WrongChunk");

    const mid = await state(r.record);
    expect([mid.open, mid.written, mid.pageCount]).to.deep.equal([true, 2 * CHUNK, 0]);
    expect(mid.textHash.equals(pages.textHash(text, 2 * CHUNK))).to.equal(true);
    expect(mid.page).to.deep.equal(page0);

    await write(r, r.recorder, 0, 2 * CHUNK, text.subarray(2 * CHUNK));
    await expectError(write(r, r.recorder, 0, text.length, Buffer.from("more")), "WrongChunk");
    await expectError(close(r, r.recorder, 1), "WrongPage");
    await expectError(close(r, stranger, 0), "ConstraintHasOne");
    await close(r, r.recorder, 0);
    await expectError(close(r, r.recorder, 0), "NoOpenPage");
    expect((await state(r.record)).lastTextHash.equals(pages.textHash(text))).to.equal(true);
  });

  it("drops an open page without a trace in the record", async () => {
    const r = await newRecord();
    const text = story(CHUNK + 50);
    const page0 = header(0, text);
    await post(r, page0, text);
    const before = await state(r.record);

    const page1 = header(1, text, page0);
    await expectError(abandon(r, r.recorder, 1), "NoOpenPage");
    await open(r, r.recorder, page1);
    await write(r, r.recorder, 1, 0, text.subarray(0, CHUNK));
    await expectError(abandon(r, r.recorder, 0), "WrongPage");
    await expectError(abandon(r, stranger, 1), "ConstraintHasOne");
    const sig = await abandon(r, r.recorder, 1);
    const [ev] = (await eventsOf(provider, program, sig)).filter((e) => e.name.toLowerCase() === "pageabandoned");
    expect((ev.data as any).written).to.equal(CHUNK);

    const after = await state(r.record);
    expect([after.open, after.written, after.pageCount, after.nextEntry]).to.deep.equal([false, 0, 1, before.nextEntry]);
    expect(after.head.equals(before.head)).to.equal(true);
    // The page can be opened again, with another header, and written from its start.
    const other = story(120, 9);
    await post(r, { ...page1, textLen: other.length, lines: 3 }, other);
    expect((await state(r.record)).pageCount).to.equal(2);
  });

  it("only the admin can change the recorder or hand over admin", async () => {
    const r = await newRecord();
    const text = story(CHUNK + 10);
    const page0 = header(0, text);
    const next = Keypair.generate();
    const admins = (signer: Keypair) => ({ admin: signer.publicKey, record: r.record });

    await open(r, r.recorder, page0);
    await write(r, r.recorder, 0, 0, text.subarray(0, CHUNK));
    await expectError(
      program.methods.setRecorder(stranger.publicKey).accountsPartial(admins(stranger)).signers([stranger]).rpc(),
      "ConstraintHasOne"
    );
    await program.methods.setRecorder(next.publicKey).accountsPartial(admins(admin)).rpc();
    // The old key is out at once, and the new one finishes the page it left open.
    await expectError(write(r, r.recorder, 0, CHUNK, text.subarray(CHUNK)), "ConstraintHasOne");
    await write(r, next, 0, CHUNK, text.subarray(CHUNK));
    await close(r, next, 0);
    expect((await state(r.record)).pageCount).to.equal(1);

    // Two-step handover: propose, then the new key must accept.
    const newAdmin = Keypair.generate();
    await program.methods.proposeAdmin(newAdmin.publicKey).accountsPartial(admins(admin)).rpc();
    await expectError(
      program.methods.acceptAdmin().accountsPartial({ newAdmin: stranger.publicKey, record: r.record }).signers([stranger]).rpc(),
      "NotPendingAdmin"
    );
    await program.methods.acceptAdmin().accountsPartial({ newAdmin: newAdmin.publicKey, record: r.record }).signers([newAdmin]).rpc();
    await expectError(program.methods.setRecorder(stranger.publicKey).accountsPartial(admins(admin)).rpc(), "ConstraintHasOne");
    await program.methods.setRecorder(r.recorder.publicKey).accountsPartial(admins(newAdmin)).signers([newAdmin]).rpc();
    expect((await state(r.record)).recorder.toBase58()).to.equal(r.recorder.publicKey.toBase58());
  });

  it("the driver posts a story's file and anyone can read it back from Solana alone", async () => {
    const r = await newRecord();
    // The driver's key pays its own fees.
    const fund = new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: r.recorder.publicKey, lamports: 1e9 }));
    await provider.sendAndConfirm(fund);

    // Three hours of story, kept the way the driver keeps it.
    const clock = { t: Date.parse("2026-12-06T00:49:41.000Z") };
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "neuron-record-")), "story.jsonl");
    const t = new Transcript(file, () => clock.t);
    t.add({ chain: 2, type: "start", genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B", program: "978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM", model: { name: "smollm2-360m-instruct", sha256: "b2cabb8a" }, next: 97_931 });
    let n = 97_930;
    const cast = ["narrator", "lily", "ben", "max"];
    const said: string[] = [];
    for (let hour = 0; hour < 3; hour++) {
      clock.t = Date.parse("2026-12-06T00:49:41.000Z") + hour * 3_600_000;
      t.add({ chain: 2, type: "chapter", chapter: 6088 + hour, opening: "The next day," });
      for (let i = 0; i < 18; i++) {
        n += 1;
        const line = `Turn ${n}: the three friends found something new by the river, and it made them all laugh out loud.`;
        said.push(line);
        t.add({ chain: 2, type: "line", n, who: cast[i % 4], question: "What happens next?", line, raw: line, slots: [n * 3, n * 3 + 2], promptTx: "tx" });
        clock.t += 20_000;
      }
    }

    // The third hour isn't over: two pages are due.
    const driver = new pages.Pages({ file, connection: provider.connection, recorder: r.recorder, id: r.id, programId: program.programId, now: () => clock.t, say: () => {} });
    expect(await driver.catchUp()).to.equal(2);
    expect(await driver.catchUp()).to.equal(0);

    // A stop in the middle of the third page: it is opened and one piece arrives.
    clock.t = Date.parse("2026-12-06T04:01:00.000Z");
    const third = pages.cutPage(file, pages.seek(file, { index: 0, offset: 0 }, 39), clock.t);
    const s2 = await state(r.record);
    const thirdHeader = { ...third.header, index: 2, prevRecordHead: s2.recordHead };
    await open(r, r.recorder, thirdHeader);
    await write(r, r.recorder, 2, 0, third.text.subarray(0, CHUNK));
    // A new driver finishes it from where Solana says it is.
    const again = new pages.Pages({ file, connection: provider.connection, recorder: r.recorder, id: r.id, programId: program.programId, now: () => clock.t, say: () => {} });
    expect(await again.catchUp()).to.equal(1);

    // From Solana's own history: the same pages, and the story word for word.
    const back = await readBack({ rpcUrl: provider.connection.rpcEndpoint, id: r.id, programId: program.programId, file });
    expect(back.problems).to.deep.equal([]);
    expect(back.unchecked).to.equal(false);
    expect(back.state.pageCount).to.equal(3);
    expect(back.state.nextEntry).to.equal(58);
    // A test validator keeps only its most recent transactions and trims them every few
    // minutes. If it trimmed since this record began, the pages it lost were checked through
    // the file and the account instead (`problems` above), and can't be read here.
    if (back.whole) {
      expect(back.pages.length).to.equal(3);
      const lines = back.pages.flatMap((p: any) => pages.parseText(p.text)).filter((l: any) => l.type === "line").map((l: any) => l.line);
      expect(lines).to.deep.equal(said);
      expect(back.pages.map((p: any) => p.header.lines)).to.deep.equal([18, 18, 18]);
    }

    // A copy of the file with one word changed no longer gives the pages Solana has.
    const forged = path.join(path.dirname(file), "forged.jsonl");
    fs.writeFileSync(forged, fs.readFileSync(file, "utf8").replace("by the river", "by the ocean"));
    const bad = await readBack({ rpcUrl: provider.connection.rpcEndpoint, id: r.id, programId: program.programId, file: forged });
    expect(bad.problems.length).to.be.greaterThan(0);
  });
});
