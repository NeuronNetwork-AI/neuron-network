// Reads the story back from Solana and checks it.
//
//   node apps/terminal/scripts/pages-check.cjs --rpc <Solana RPC URL> [--id 1] [--program <address>]
//       [--record story.jsonl] [--out pages.txt] [--print]
//
// The driver posts the story to Solana a page at a time (pages.cjs, programs/neuron_record).
// This needs nothing from our servers: it lists every transaction that touched the record's
// account, reads the pages' headers and text out of them, and works out again what the
// program worked out, the hash of each page's text and the chain of pages. They must end on
// the fingerprint the account holds now.
//
// With `--record`, a copy of the story's file (apps/terminal/scripts/story-backup.cjs keeps one): every page
// must be exactly what that file gives for the entries the page names.
// `--out` writes the pages' text as it is on Solana; `--print` prints the story.
//
// Not every node keeps all of Solana's history. One that keeps only the recent part gives the
// record's last pages and not its first, so the account's fingerprint can't be worked out
// again from its transactions. This then says so, checks the pages it can read, and with
// `--record` checks the account another way that needs no history: the file, cut into pages
// the way the driver cuts it, must give the account's fingerprint. Without `--record` it ends
// with exit code 2: nothing was found wrong, and not everything could be checked.

const fs = require("fs");
const { PublicKey, Connection, Transaction } = require("@solana/web3.js");
const { pages } = require("../story/index.cjs");

const { ZERO } = pages;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(url, method, params) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = r.status === 429 ? null : await r.json();
    // A public node asks for a pause when it is read too fast: with the HTTP status, or in
    // its answer.
    const slow = !j || (j.error && (j.error.code === 429 || /too many requests/i.test(String(j.error.message))));
    if (slow && tries < 12) {
      await sleep(Math.min(750 * (tries + 1), 6_000) + Math.floor(Math.random() * 400));
      continue;
    }
    if (!j) throw new Error(`${method}: the node asks to be read more slowly, and kept asking`);
    if (j.error) throw new Error(`${method}: ${j.error.message}`);
    return j.result;
  }
}

/** Every successful transaction that named `address`, oldest first. */
async function history(connection, address) {
  const out = [];
  for (let before; ; ) {
    const batch = await connection.getSignaturesForAddress(address, { before, limit: 1000 }, "confirmed");
    out.push(...batch.filter((s) => !s.err));
    if (batch.length < 1000) break;
    before = batch[batch.length - 1].signature;
  }
  return out.reverse();
}

/** What a transaction told the program to do, in order: its own instructions only. */
async function instructionsOf(url, signature, programId) {
  const tx = await rpc(url, "getTransaction", [signature, { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  if (!tx) throw new Error(`Solana doesn't have transaction ${signature} any more`);
  const raw = Buffer.from(tx.transaction[0], "base64");
  let parsed;
  try {
    parsed = Transaction.from(raw);
  } catch (_) {
    return { blockTime: tx.blockTime, instructions: [], unread: true };
  }
  return { blockTime: tx.blockTime, instructions: parsed.instructions.filter((i) => i.programId.equals(programId)).map((i) => pages.decodeIx(i.data)).filter(Boolean) };
}

/**
 * Does again what the program did with `steps` ({ signature, blockTime, instruction } in the
 * order Solana took them): gives the closed pages with their text, what the record must hold
 * after them, and anything that doesn't fit. `from` is where the record stood before the
 * first step, when the steps don't go back to its start ({ pageCount, nextEntry, recordHead });
 * the fingerprint of the pages (`head`) is then unknown and stays null.
 */
function replay(steps, from = null) {
  const out = { pages: [], abandoned: 0, problems: [], pageCount: 0, nextEntry: 0, recordHead: ZERO, head: ZERO, textBytes: 0, open: null };
  if (from) Object.assign(out, { pageCount: from.pageCount, nextEntry: from.nextEntry, recordHead: from.recordHead, head: null });
  for (const { signature, blockTime, instruction: d } of steps) {
    const odd = (why) => out.problems.push(`${signature}: ${why}`);
    if (d.name === "open_page") {
      const h = d.header;
      if (out.open) odd("a page was opened while another was open");
      if (h.index !== out.pageCount) odd(`page ${h.index} was opened when page ${out.pageCount} was next`);
      if (h.firstEntry !== out.nextEntry) odd(`page ${h.index} starts at entry ${h.firstEntry}, not ${out.nextEntry}`);
      if (!h.prevRecordHead.equals(out.recordHead)) odd(`page ${h.index} doesn't start from the fingerprint the page before ended on`);
      out.open = { header: h, pieces: [], written: 0, transactions: [signature] };
    } else if (d.name === "write_text") {
      if (!out.open || d.index !== out.open.header.index) odd("text for a page that isn't open");
      else if (d.offset !== out.open.written) odd(`a piece at ${d.offset} when ${out.open.written} bytes had arrived`);
      else {
        out.open.pieces.push(d.bytes);
        out.open.written += d.bytes.length;
        out.open.transactions.push(signature);
      }
    } else if (d.name === "close_page") {
      if (!out.open || d.index !== out.open.header.index) {
        odd("a page was closed that isn't open");
        continue;
      }
      const { header } = out.open;
      const text = Buffer.concat(out.open.pieces);
      if (text.length !== header.textLen) odd(`page ${header.index} was closed with ${text.length} of its ${header.textLen} bytes`);
      const textHash = pages.textHash(text);
      if (out.head) out.head = pages.nextHead(out.head, header, textHash);
      out.pages.push({ header, text, textHash, head: out.head, postedAt: blockTime, transactions: [...out.open.transactions, signature] });
      out.pageCount += 1;
      out.nextEntry = header.lastEntry + 1;
      out.recordHead = header.recordHead;
      out.textBytes += text.length;
      out.open = null;
    } else if (d.name === "abandon_page") {
      if (!out.open || d.index !== out.open.header.index) odd("a page was abandoned that isn't open");
      out.open = null;
      out.abandoned += 1;
    }
  }
  return out;
}

/** What is different between the replayed pages and the record's account. Pages replayed
 *  from the middle of the record (`replayed.head` is null) can't give the count of its text
 *  or the fingerprint of all its pages, so those two aren't compared. */
function against(replayed, state) {
  const problems = [];
  const hex = (b) => b.toString("hex");
  if (state.pageCount !== replayed.pageCount) problems.push(`the account says ${state.pageCount} pages, the transactions give ${replayed.pageCount}`);
  if (state.nextEntry !== replayed.nextEntry) problems.push(`the account's next entry is ${state.nextEntry}, the transactions give ${replayed.nextEntry}`);
  if (!state.recordHead.equals(replayed.recordHead)) problems.push(`the account's file fingerprint is ${hex(state.recordHead)}, the last page's is ${hex(replayed.recordHead)}`);
  if (!replayed.head) return problems;
  if (state.textBytes !== replayed.textBytes) problems.push(`the account counts ${state.textBytes} bytes of text, the transactions carry ${replayed.textBytes}`);
  if (!state.head.equals(replayed.head)) problems.push(`the account's fingerprint of the pages is ${hex(state.head)}, the transactions give ${hex(replayed.head)}`);
  return problems;
}

/** The file's fingerprint before entry `index`: the hash of the entry before it (zeros
 *  before the first). Null if the file doesn't hold that entry. */
function headBefore(file, index) {
  if (index === 0) return ZERO;
  const at = pages.seek(file, { index: 0, offset: 0 }, index - 1);
  if (!at) return null;
  let hash = null;
  pages.readEntries(file, at, (it) => {
    hash = it.hash;
    return false;
  });
  return hash;
}

/** What is different between the pages and the story's file at `file`. The pages follow one
 *  another; the first needn't be the record's first. */
function againstFile(list, file) {
  const problems = [];
  if (!list.length) return problems;
  let cursor = { index: 0, offset: 0 };
  let prev = headBefore(file, list[0].header.firstEntry);
  if (!prev) return [`page ${list[0].header.index}: the file doesn't hold the entry before ${list[0].header.firstEntry}`];
  for (const p of list) {
    const page = pages.pageOfRange(file, cursor, p.header.firstEntry, p.header.lastEntry);
    if (!page) {
      problems.push(`page ${p.header.index}: the file doesn't hold entries ${p.header.firstEntry} to ${p.header.lastEntry}`);
      break;
    }
    const header = { ...page.header, index: p.header.index, prevRecordHead: prev };
    if (!pages.headerBytes(header).equals(pages.headerBytes(p.header))) problems.push(`page ${p.header.index}: its header isn't what the file gives for entries ${p.header.firstEntry} to ${p.header.lastEntry}`);
    if (!page.text.equals(p.text)) problems.push(`page ${p.header.index}: its text isn't what the file gives`);
    cursor = page.next;
    prev = page.header.recordHead;
  }
  return problems;
}

/**
 * Needs none of Solana's history: cuts `file` into pages the way the driver does, up to the
 * entry the account has reached, and works out the fingerprint the account must then hold.
 * Gives what is different. The program only ever adds a page to that fingerprint after
 * hashing the text it was sent, so the same fingerprint means the same pages, word for word.
 */
function accountAgainstFile(state, file) {
  const hex = (b) => b.toString("hex");
  let cursor = { index: 0, offset: 0 };
  let head = ZERO;
  let recordHead = ZERO;
  let textBytes = 0;
  let count = 0;
  while (cursor.index < state.nextEntry) {
    // Every hour of the file counts as over: the account says how far the pages go.
    const page = pages.cutPage(file, cursor, Number.MAX_SAFE_INTEGER);
    if (!page) return [`the file holds ${cursor.index} entries, the account's pages cover ${state.nextEntry}`];
    if (page.header.lastEntry >= state.nextEntry) return [`the file's hours don't end where the account's pages do: its page ${count} runs to entry ${page.header.lastEntry}, the account's pages stop before entry ${state.nextEntry}`];
    const header = { ...page.header, index: count, prevRecordHead: recordHead };
    head = pages.nextHead(head, header, pages.textHash(page.text));
    recordHead = header.recordHead;
    textBytes += header.textLen;
    count += 1;
    cursor = page.next;
  }
  const problems = [];
  if (state.pageCount !== count) problems.push(`the account says ${state.pageCount} pages, the file gives ${count}`);
  if (state.textBytes !== textBytes) problems.push(`the account counts ${state.textBytes} bytes of text, the file gives ${textBytes}`);
  if (!state.recordHead.equals(recordHead)) problems.push(`the account's file fingerprint is ${hex(state.recordHead)}, the file gives ${hex(recordHead)}`);
  if (!state.head.equals(head)) problems.push(`the account's fingerprint of the pages is ${hex(state.head)}, the file gives ${hex(head)}`);
  return problems;
}

/**
 * Checks what a node's history gave for the record (`steps`, oldest first) against the
 * record's account (`state`) and, if there is one, a copy of the story's file.
 *
 * The record's first transaction starts it. A node whose history doesn't go back that far
 * (`whole` is false) gives the pages from the first one it saw opened; those are checked, and
 * what comes before them can't be read. The file then checks the account without the
 * history. With neither all the history nor the file, the account's fingerprint stays
 * unchecked (`unchecked`).
 */
function checkSteps(steps, state, file = null) {
  const whole = steps.length > 0 && steps[0].instruction.name === "initialize";
  let replayed;
  if (whole) replayed = replay(steps);
  else {
    const at = steps.findIndex((s) => s.instruction.name === "open_page");
    const first = at < 0 ? null : steps[at].instruction.header;
    replayed = first ? replay(steps.slice(at), { pageCount: first.index, nextEntry: first.firstEntry, recordHead: first.prevRecordHead }) : replay([], { pageCount: state.pageCount, nextEntry: state.nextEntry, recordHead: state.recordHead });
  }
  const problems = [...replayed.problems, ...against(replayed, state)];
  if (file) problems.push(...againstFile(replayed.pages, file));
  if (file && !whole) problems.push(...accountAgainstFile(state, file));
  return { pages: replayed.pages, abandoned: replayed.abandoned, open: replayed.open, problems, whole, unchecked: !whole && !file };
}

/** Everything at once: the record's pages as Solana has them, checked. */
async function readBack({ rpcUrl, id = 1, programId = pages.PROGRAM_ID, file = null, each = () => {} }) {
  const connection = new Connection(rpcUrl, "confirmed");
  const record = pages.recordPda(id, programId);
  const account = await connection.getAccountInfo(record, "confirmed");
  if (!account) throw new Error(`there is no record ${record.toBase58()} on that network`);
  const state = pages.parseRecord(account.data);
  const signatures = await history(connection, record);
  const steps = [];
  let unread = 0;
  for (let i = 0; i < signatures.length; i += 4) {
    const batch = await Promise.all(signatures.slice(i, i + 4).map((s) => instructionsOf(rpcUrl, s.signature, programId).then((t) => ({ signature: s.signature, ...t }))));
    for (const t of batch) {
      if (t.unread) unread += 1;
      for (const instruction of t.instructions) steps.push({ signature: t.signature, blockTime: t.blockTime, instruction });
    }
    each(Math.min(i + 4, signatures.length), signatures.length);
  }
  const checked = checkSteps(steps, state, file);
  if (unread) checked.problems.push(`${unread} transaction${unread === 1 ? "" : "s"} couldn't be read`);
  return { record, state, transactions: signatures.length, ...checked };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 || process.argv[i + 1] === undefined ? fallback : process.argv[i + 1];
}

async function main() {
  const rpcUrl = arg("rpc", null);
  if (!rpcUrl) throw new Error("usage: node apps/terminal/scripts/pages-check.cjs --rpc <Solana RPC URL> [--id 1] [--program <address>] [--record story.jsonl] [--out pages.txt] [--print]");
  const file = arg("record", null);
  const r = await readBack({ rpcUrl, id: Number(arg("id", 1)), programId: new PublicKey(arg("program", pages.PROGRAM_ID.toBase58())), file });
  const count = (n, word) => `${n.toLocaleString("en-US")} ${word === "entry" && n !== 1 ? "entries" : word + (n === 1 ? "" : "s")}`;
  const lines = r.pages.reduce((n, p) => n + p.header.lines, 0);
  const turns = r.pages.filter((p) => p.header.lastTurn);
  const turnsRead = turns.length ? ` (turns ${turns[0].header.firstTurn} to ${turns[turns.length - 1].header.lastTurn})` : "";
  const head = r.state.head.toString("hex");
  console.log(`record ${r.record.toBase58()} on ${pages.hostOf(rpcUrl)}: ${count(r.transactions, "transaction")}`);
  // The pages that could be read, as "pages 146 to 159".
  const read = r.pages.length ? `page${r.pages.length === 1 ? "" : "s"} ${r.pages[0].header.index}${r.pages.length === 1 ? "" : ` to ${r.pages[r.pages.length - 1].header.index}`}` : "";
  if (r.whole) console.log(`${count(r.pages.length, "page")}, ${count(r.state.nextEntry, "entry")}, ${count(lines, "line")}${turnsRead}, ${count(r.state.textBytes, "byte")} of text`);
  else {
    console.log(`the account holds ${count(r.state.pageCount, "page")}, ${count(r.state.nextEntry, "entry")}, ${count(r.state.textBytes, "byte")} of text`);
    console.log(r.pages.length ? `this node doesn't keep all of Solana's history: ${read} can be read from it, ${count(lines, "line")}${turnsRead}, and nothing before` : "this node doesn't keep all of Solana's history: none of the record's pages can be read from it");
  }
  if (r.abandoned) console.log(`${count(r.abandoned, "page")} started and dropped before being closed`);
  if (r.open) console.log(`page ${r.open.header.index} is open, with ${r.open.written} of its ${r.open.header.textLen} bytes`);
  if (r.problems.length) console.log("the pages did NOT check out:");
  else if (r.whole) {
    console.log(`every page follows the one before it, and they end on the account's fingerprint ${head}`);
    if (file) console.log(`${file} gives the same pages, word for word`);
  } else {
    if (r.pages.length) console.log(`${read} ${r.pages.length === 1 ? "ends" : "follow one another and end"} where the account does${file ? `, and ${file} gives the same ${r.pages.length === 1 ? "page" : "pages"}, word for word` : ""}`);
    if (file) console.log(`cut into pages the way the driver cuts it, ${file} gives the account's fingerprint ${head}: all ${count(r.state.pageCount, "page")} on the account are that file's`);
    else console.log(`the account's fingerprint ${head} covers every page, and it can't be worked out again from here: that takes a node with all of Solana's history, or a copy of the story's file (--record)`);
  }
  for (const p of r.problems) console.error(`  ${p}`);
  const out = arg("out", null);
  if (out) fs.writeFileSync(out, Buffer.concat(r.pages.map((p) => p.text)));
  if (process.argv.includes("--print")) {
    for (const p of r.pages) {
      for (const l of pages.parseText(p.text)) {
        if (l.type === "chapter") console.log(`\n— Chapter ${l.chapter} —`);
        else if (l.type === "line") console.log(`${l.who}: ${l.line}`);
      }
    }
  }
  // 1: something doesn't check out. 2: nothing wrong was found, and not all of it could be
  // checked.
  return r.problems.length ? 1 : r.unchecked ? 2 : 0;
}

if (require.main === module) {
  main().then(
    (code) => pages.finish(code),
    (e) => {
      console.error(e.message || e);
      pages.finish(1);
    },
  );
}

module.exports = { history, instructionsOf, replay, against, againstFile, accountAgainstFile, headBefore, checkSteps, readBack };
