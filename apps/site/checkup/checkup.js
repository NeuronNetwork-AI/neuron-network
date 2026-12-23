// Wallet check-up page: sends the address to the check-up's server (apps/checkup/server.cjs, behind
// the site at /checkup/...), shows what it found worst first, and removes open approvals with
// one transaction the reader's own wallet signs (fix.js builds it; this file checks it again
// before the wallet sees it). Everything a token's creator or a stranger wrote (token names,
// addresses) goes in as text, never as markup.
(() => {
  const D = window.NeuronCheckup;
  const F = window.NeuronCheckupFix;
  const form = document.querySelector("[data-form]");
  const input = document.querySelector("[data-address]");
  const submit = document.querySelector("[data-submit]");
  const status = document.querySelector("[data-status]");
  const results = document.querySelector("[data-results]");
  const mine = document.querySelector("[data-mine]");
  const pick = document.querySelector("[data-pick]");
  if (!D || !F || !form) return;

  // ---- small helpers --------------------------------------------------------------------------
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    for (const k of kids) if (k != null && k !== false) n.append(k);
    return n;
  };
  const short = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || "");
  const plural = (n, one, many) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  /** "once", "twice", "3 times". */
  const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n.toLocaleString("en-US")} times`);
  const say = (text, kind) => {
    status.textContent = text || "";
    status.className = `cu__status${kind ? ` is-${kind}` : ""}`;
  };

  /** A whole-unit amount ("10000", 9 decimals) as people write it: "0.00001". */
  function amount(raw, decimals) {
    const d = Number(decimals) || 0;
    let s = String(raw || "0").replace(/^0+(?=\d)/, "");
    if (d === 0) return Number(s).toLocaleString("en-US");
    s = s.padStart(d + 1, "0");
    const whole = s.slice(0, -d);
    const frac = s.slice(-d).replace(/0+$/, "");
    return `${Number(whole).toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
  }
  const date = (t) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  /** "45 seconds", "2 minutes", "3 hours", "4 days". */
  function span(s) {
    if (s < 90) return plural(Math.max(1, Math.round(s)), "second", "seconds");
    if (s < 5400) return plural(Math.round(s / 60), "minute", "minutes");
    if (s < 129600) return plural(Math.round(s / 3600), "hour", "hours");
    return plural(Math.round(s / 86400), "day", "days");
  }
  const tx = (sig, text = "View the transaction") => {
    const a = el("a", "cu__ext", text, el("span", "", " ↗"));
    a.href = `https://explorer.solana.com/tx/${encodeURIComponent(sig)}`;
    a.target = "_blank";
    a.rel = "noopener";
    a.lastChild.setAttribute("aria-hidden", "true");
    return a;
  };
  /** What a token is called: its symbol where Helius knows one, else its mint, short. */
  const token = (mint, tokens) => {
    if (mint === "SOL") return "SOL";
    const t = tokens && tokens[mint];
    return (t && (t.symbol || t.name)) || short(mint);
  };
  /** The asset a transfer moved, with its amount: "0.00001 SOL", "0.001 USDT". */
  const moved = (asset, raw, decimals, tokens) => `${amount(raw, decimals)} ${token(asset, tokens)}`;

  /** An address in full, its first and last four characters marked: what a wallet shows. `ends`
   *  says which of them match the address it's compared with ("both", "start", "end"), and
   *  those are marked as the same. */
  function address(a, ends) {
    const n = D.ENDS;
    const start = el("span", ends === "both" || ends === "start" ? "addr__end is-same" : "addr__end", a.slice(0, n));
    const end = el("span", ends === "both" || ends === "end" ? "addr__end is-same" : "addr__end", a.slice(-n));
    return el("code", "addr", start, el("span", "addr__mid", a.slice(n, -n)), end);
  }

  // ---- the check ------------------------------------------------------------------------------
  let busy = false;
  let last = null; // the last scan, for the fix

  async function api(path, body, seconds = 60) {
    const signal = AbortSignal.timeout?.(seconds * 1000);
    let r = null;
    let j = null;
    try {
      r = await fetch(`/checkup/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal } : { signal });
      j = await r.json();
    } catch (_) {}
    if (!r || !j || !r.ok) throw new Error((j && j.error) || "The check-up didn't answer. Try again in a moment.");
    return j;
  }

  async function check(addr) {
    if (busy) return;
    addr = String(addr || "").trim();
    if (!F.isAddress(addr)) {
      say(addr ? "That isn't a Solana address. An address is 32 to 44 letters and numbers, with no 0, O, I or l." : "Paste a Solana address first.", "error");
      input.focus();
      return;
    }
    busy = true;
    submit.disabled = true;
    results.hidden = true;
    results.replaceChildren();
    say("Reading the last 500 transactions…", "busy");
    const slow = setTimeout(() => say("Still reading the last 500 transactions. A busy wallet takes longer.", "busy"), 10_000);
    try {
      const r = await api("scan", { address: addr });
      last = r;
      say("");
      render(r);
    } catch (e) {
      say(e.message, "error");
    } finally {
      clearTimeout(slow);
      busy = false;
      submit.disabled = false;
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    check(input.value);
  });
  // A whole address pasted into an empty box is checked at once.
  input.addEventListener("paste", (e) => {
    const text = (e.clipboardData && e.clipboardData.getData("text")) || "";
    if (input.value.trim() === "" && F.isAddress(text.trim())) {
      e.preventDefault();
      input.value = text.trim();
      check(input.value);
    }
  });

  // ---- what it found --------------------------------------------------------------------------
  function render(r) {
    const out = [];
    if (r.kind === "token-account") {
      const b = el("button", "btn btn--secondary btn--small", `Check ${short(r.wallet)}`);
      b.type = "button";
      b.addEventListener("click", () => {
        input.value = r.wallet;
        check(r.wallet);
      });
      out.push(el("div", "card cu__card", el("h2", "cu__h", "That's a token account, not a wallet"), el("p", "", `It holds one kind of token for the wallet ${short(r.wallet)}. Check that wallet instead.`), b));
    } else if (!["wallet", "empty", "handed"].includes(r.kind)) {
      const what = r.kind === "mint" ? "a token's mint" : r.kind === "program" ? "a program" : "an account a program keeps";
      out.push(el("div", "card cu__card", el("h2", "cu__h", "That address isn't a wallet"), el("p", "", `It's ${what}. The check-up reads wallets: paste the address you send from and receive at.`)));
    } else {
      out.push(summary(r));
      if (r.kind === "handed") out.push(handedWallet(r));
      for (const l of r.losses) out.push(loss(l, r));
      if (r.delegates.length) out.push(approvals(r));
      if (r.closers.length) out.push(closers(r));
      if (r.fakes.length) out.push(fakes(r));
      if (r.handovers.some((h) => h.type === "owner")) out.push(handovers(r));
      if (!problems(r)) out.push(clean(r));
      out.push(share(r));
    }
    results.replaceChildren(...out);
    results.hidden = false;
    const h = results.querySelector("h2");
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
    results.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }

  const openDelegates = (r) => r.delegates.filter((d) => !d.removed);
  const problems = (r) => r.losses.length + openDelegates(r).length + r.closers.length + r.fakeCount + r.handovers.filter((h) => h.type === "owner").length + (r.kind === "handed" ? 1 : 0);

  function summary(r) {
    const parts = [];
    if (r.kind === "handed") parts.push("the wallet was handed to a program");
    if (r.losses.length) parts.push(plural(r.losses.length, "payment to a fake", "payments to fakes"));
    const open = openDelegates(r).length;
    if (open) parts.push(plural(open, "open permission", "open permissions"));
    if (r.fakeCount) parts.push(plural(r.fakeCount, "fake address", "fake addresses"));
    const handed = r.handovers.filter((h) => h.type === "owner").length;
    if (handed) parts.push(plural(handed, "token account handed over", "token accounts handed over"));
    const head = parts.length ? parts.join(", ").replace(/^./, (c) => c.toUpperCase()).replace(/, ([^,]*)$/, " and $1") : "Nothing wrong found";
    const h = r.history;
    const range = !h || !h.read ? "This address has no transactions yet." : h.all ? `From all ${plural(h.read, "transaction", "transactions")}, ${date(h.from)} to ${date(h.to)}.` : `From the last ${h.read.toLocaleString("en-US")} transactions, ${date(h.from)} to ${date(h.to)}.`;
    const card = el("div", `card cu__card cu__summary${parts.length ? " is-found" : " is-clean"}`, el("p", "hud", "Wallet ", el("span", "cu__who", short(r.address))), el("h2", "cu__h", head), el("p", "cu__sub", range));
    card.dataset.summary = "";
    return card;
  }

  function handedWallet(r) {
    return el(
      "div",
      "card cu__card is-danger",
      el("h2", "cu__h", "This wallet was handed to a program"),
      el("p", "", `A transaction made ${short(r.owner)}, a program, the owner of this wallet's account. Since then the SOL in it moves only as that program says, and that can't be undone. Stop using this wallet, and don't send anything to it.`),
      el("p", "cu__tech", "Technically: the account's owner is ", el("code", "", r.owner), ", not the System Program, and it holds no data."),
    );
  }

  function loss(l, r) {
    const real = l.real;
    return el(
      "div",
      "card cu__card is-danger",
      el("h2", "cu__h", `You sent ${moved(l.asset, l.amount, l.decimals, r.tokens)} to a fake address on ${date(l.at)}`),
      el(
        "p",
        "",
        `It looks like an address you've ${real && real.paid ? `paid ${times(real.paid)}` : "dealt with"}.`,
        l.dustFirst ? " It had sent you a tiny amount first, so it was in your history." : "",
        " A payment on Solana can't be taken back.",
      ),
      pair(l.imitates, l.fake, l.ends, real ? realLine(real) : "", ""),
      el("p", "cu__more", tx(l.sig)),
    );
  }

  const realLine = (real) => {
    const n = [];
    if (real.paid) n.push(`You paid it ${times(real.paid)}`);
    if (real.got) n.push(`${n.length ? "it" : "It"} paid you ${times(real.got)}`);
    return `${n.join(" and ")}, last on ${date(real.last)}`;
  };

  /** The real address over its fake: each in full, the matching ends marked. */
  function pair(real, fake, ends, realNote, fakeNote) {
    return el(
      "dl",
      "cu__pair",
      el("div", "cu__side", el("dt", "cu__tag", "Real"), el("dd", "", address(real, ends), realNote ? el("span", "cu__meta", realNote) : null)),
      el("div", "cu__side is-fake", el("dt", "cu__tag", "Fake"), el("dd", "", address(fake, ends), fakeNote ? el("span", "cu__meta", fakeNote) : null)),
    );
  }

  function fakes(r) {
    // Grouped under the real address each one copies.
    const groups = new Map();
    for (const f of r.fakes) {
      if (!groups.has(f.imitates)) groups.set(f.imitates, []);
      groups.get(f.imitates).push(f);
    }
    const list = el("div", "cu__groups");
    // A busy wallet can have dozens: the first few groups show, the rest behind a button.
    const SHOW = 5;
    let shown = 0;
    let hidden = 0;
    for (const [real, fs] of groups) {
      const rows = fs.map((f) => {
        const when = `Sent you ${moved(f.dust.asset, f.dust.amount, f.dust.decimals, r.tokens)} on ${date(f.firstAt)}${f.after != null ? `, ${span(f.after)} after you last dealt with the real one` : ""}${f.times > 1 ? `, ${times(f.times)} in all` : ""}.`;
        const match = f.ends === "both" ? "Same first and last four characters" : f.ends === "start" ? "Same first four characters" : "Same last four characters";
        return el("div", "cu__side is-fake", el("dt", "cu__tag", "Fake"), el("dd", "", address(f.fake, f.ends), el("span", "cu__meta", `${match}. ${when} `, tx(f.sig))));
      });
      const ends = fs.some((f) => f.ends === "both") ? "both" : fs[0].ends;
      const g = el("dl", "cu__pair", el("div", "cu__side", el("dt", "cu__tag", "Real"), el("dd", "", address(real, ends), fs[0].real ? el("span", "cu__meta", realLine(fs[0].real)) : null)), ...rows);
      if (shown++ >= SHOW) {
        g.hidden = true;
        hidden += fs.length;
      }
      list.append(g);
    }
    if (hidden) {
      const b = el("button", "btn btn--secondary btn--small cu__all", `Show ${plural(hidden, "more fake", "more fakes")}`);
      b.type = "button";
      b.addEventListener("click", () => {
        for (const g of list.querySelectorAll("dl[hidden]")) g.hidden = false;
        b.remove();
      });
      list.append(b);
    }
    const more = r.fakeCount > r.fakes.length ? el("p", "cu__fine", `Another ${(r.fakeCount - r.fakes.length).toLocaleString("en-US")} aren't listed here. These ${r.fakes.length} are the closest copies, newest first.`) : null;
    const strangers = r.strangers ? el("p", "cu__fine", `${plural(r.strangers, "other address", "other addresses")} sent you tiny amounts without looking like one you use. That's usually advertising. Ignore it.`) : null;
    return el(
      "section",
      "card cu__card",
      el("h2", "cu__h", r.fakeCount === 1 ? "Never copy this address" : "Never copy these addresses"),
      el("p", "", `${r.fakeCount === 1 ? "This address" : "Each of these"} sent your wallet a tiny amount so it would show up in your history, and starts or ends like an address you really use. Wallets show only the marked characters, so in a list the two look the same. Copy addresses from a saved contact, never from your history.`),
      list,
      more,
      strangers,
    );
  }

  function approvals(r) {
    const rows = r.delegates.map((d) => {
      const box = el("input");
      box.type = "checkbox";
      box.checked = !d.removed;
      box.disabled = Boolean(d.removed);
      box.dataset.account = d.account;
      const what = d.any ? "any amount" : `up to ${amount(d.allowed, d.decimals)}`;
      const name = token(d.mint, r.tokens);
      const held = d.removed ? (d.balance === "0" ? "The account is empty." : `You hold ${amount(d.balance, d.decimals)} ${name} in it.`) : d.balance === "0" ? "The account is empty now, but anything that arrives in it can be taken." : d.covers ? `You hold ${amount(d.balance, d.decimals)} ${name} in it, and all of it can be taken.` : `You hold ${amount(d.balance, d.decimals)} ${name} in it, and up to ${amount(d.allowed, d.decimals)} can be taken.`;
      const row = el(
        "li",
        `cu__perm${d.removed ? " is-done" : ""}`,
        el("label", "cu__check", box, el("span", "sr-only", `Remove the permission on ${token(d.mint, r.tokens)}`)),
        el(
          "div",
          "",
          el("p", "cu__perm-h", el("b", "", token(d.mint, r.tokens)), ` · ${short(d.delegate)} can move ${what}`),
          el("p", "cu__meta", held, d.since ? ` Given on ${date(d.since.at)}.` : "", d.removed ? el("span", "cu__done", " Removed.") : ""),
        ),
      );
      row.title = `Token account ${d.account}\nAllowed to ${d.delegate}`;
      return row;
    });
    const open = openDelegates(r);
    const button = el("button", "btn btn--primary", "");
    button.type = "button";
    button.dataset.fix = "";
    const note = el("p", "cu__fixnote", "");
    const update = () => {
      const n = rows.filter((row) => row.querySelector("input:checked")).length;
      button.textContent = n ? `Remove ${plural(n, "permission", "permissions")}` : "Pick a permission to remove";
      button.disabled = !n;
      note.textContent = n ? `One transaction your wallet signs. It removes ${n === 1 ? "this permission" : "these permissions"} and nothing else. It moves no tokens or SOL, and the fee is about 0.000005 SOL.` : "";
    };
    for (const row of rows) row.querySelector("input").addEventListener("change", update);
    update();
    const out = el("div", "cu__fixout", "");
    out.setAttribute("aria-live", "polite");
    button.addEventListener("click", () => fix(r, rows, button, out));
    return el(
      "section",
      `card cu__card${open.length ? " is-warn" : ""}`,
      el("h2", "cu__h", open.length ? "Someone else can move your tokens" : "Permissions removed"),
      el("p", "", open.length ? "You gave these permissions when you signed something on a site or in an app. Some apps need one while you use them. A drainer asks for one and uses it later. If you don't know why one is there, remove it." : "Nobody else can move these tokens now. They stayed where they were."),
      el("ul", "cu__perms", ...rows),
      open.length ? el("div", "cu__fix", button, note) : null,
      out,
    );
  }

  function closers(r) {
    const rows = r.closers.map((c) => {
      const native = c.native;
      const text = native
        ? `${short(c.closer)} can close your wrapped SOL account and take the ${amount(c.lamports, 9)} SOL in it. Move what's in it to another account of yours.`
        : `${short(c.closer)} can close your ${token(c.mint, r.tokens)} account once it's empty, and keep the small deposit it holds.`;
      return el("li", "cu__perm", el("div", "", el("p", "cu__perm-h", el("b", "", token(c.mint, r.tokens))), el("p", "cu__meta", text)));
    });
    return el("section", "card cu__card is-warn", el("h2", "cu__h", "Someone else can close your token accounts"), el("p", "", "Only whoever holds this right can give it up, so the check-up can't remove it for you."), el("ul", "cu__perms", ...rows));
  }

  function handovers(r) {
    // One line per address they went to, on each day.
    const groups = new Map();
    for (const h of r.handovers.filter((x) => x.type === "owner")) {
      const k = `${h.to} ${date(h.time)}`;
      if (!groups.has(k)) groups.set(k, { to: h.to, time: h.time, sig: h.sig, list: [] });
      groups.get(k).list.push(h);
    }
    const items = [...groups.values()].map((g) => {
      const names = [...new Set(g.list.map((h) => token(h.mint, r.tokens)))];
      const back = g.list.filter((h) => h.mineAgain).length;
      return el(
        "li",
        "cu__perm",
        el(
          "div",
          "",
          el("p", "cu__perm-h", el("b", "", date(g.time)), ` · ${plural(g.list.length, "token account", "token accounts")} to ${short(g.to)}`),
          el("p", "cu__meta", `${names.slice(0, 6).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}. ${back ? `${back === g.list.length ? "They are" : `${back} of them ${back === 1 ? "is" : "are"}`} yours again now, empty. ` : ""}`, tx(g.sig)),
        ),
      );
    });
    return el(
      "section",
      "card cu__card is-danger",
      el("h2", "cu__h", "Token accounts you handed over"),
      el("p", "", "Your wallet signed transactions that made someone else the owner of these token accounts. What was in them became theirs. If you didn't mean to, the site that asked you to sign was a drainer. Don't sign anything there again."),
      el("ul", "cu__perms", ...items),
    );
  }

  function clean(r) {
    return el(
      "section",
      "card cu__card",
      el("h2", "cu__h", "How to stay clear of poisoning"),
      el("p", "", "Scammers send tiny amounts from addresses that start and end like ones you pay, hoping you'll copy theirs from your history next time. Copy addresses from a saved contact or from where you first got them, and check more than the first and last few characters."),
      r.strangers ? el("p", "cu__fine", `${plural(r.strangers, "address", "addresses")} sent you tiny amounts without looking like one you use. That's usually advertising. Ignore it.`) : null,
    );
  }

  function share(r) {
    const found = r.fakeCount ? `found ${plural(r.fakeCount, "fake address", "fake addresses")} made to look like ones I pay` : "found no fake addresses";
    const text = `I checked my Solana wallet for address poisoning and ${found}.`;
    const a = el("a", "btn btn--secondary btn--small", "Share on X");
    a.href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent("https://neuronnetwork.dev/go/x/checkup/")}`;
    a.target = "_blank";
    a.rel = "noopener";
    const again = el("button", "btn btn--secondary btn--small", "Check another address");
    again.type = "button";
    again.addEventListener("click", () => {
      input.value = "";
      input.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    return el("div", "cu__end", again, a);
  }

  // ---- removing approvals ---------------------------------------------------------------------
  async function fix(r, rows, button, out) {
    const chosen = r.delegates.filter((d) => !d.removed && rows.some((row) => row.querySelector(`input[data-account="${CSS.escape(d.account)}"]:checked`)));
    if (!chosen.length) return;
    const tell = (...nodes) => out.replaceChildren(...nodes.map((n) => (typeof n === "string" ? el("p", "", n) : n)));
    button.disabled = true;
    try {
      const w = await walletFor(r.address, tell);
      if (!w) return;
      if (!w.send) return tell(`${w.name} can't send a transaction from a web page. Open this page in Phantom or Solflare and try again.`);
      tell("Getting the transaction ready…");
      const { blockhash } = await api("blockhash", null, 20);
      const txs = F.revokeTransactions(r.address, chosen.map((d) => ({ account: d.account, program: d.program })), blockhash);
      // The page checks what it built before the wallet sees it: Revokes, by this wallet, on
      // exactly the accounts chosen.
      const listed = txs.flatMap((t) => {
        const read = F.readRevokes(t);
        if (read.signer !== r.address) throw new Error("wrong signer");
        return read.revokes.map((x) => x.account);
      });
      if (listed.join() !== chosen.map((d) => d.account).join()) throw new Error("the transaction doesn't match what was chosen");
      const sigs = [];
      for (let i = 0; i < txs.length; i++) {
        tell(txs.length > 1 ? `Approve transaction ${i + 1} of ${txs.length} in ${w.name}.` : `Approve it in ${w.name}.`);
        // The blockhash is one the server read at "confirmed", so the wallet checks the
        // transaction there too: at "finalized" a blockhash that new isn't known yet.
        sigs.push(F.encode(await w.send(txs[i], { preflightCommitment: "confirmed" })));
      }
      tell("Sent. Waiting for Solana to show it…");
      const gone = await waitUntilRemoved(r.address, chosen);
      for (const d of chosen) if (gone.has(d.account)) d.removed = true;
      const done = chosen.filter((d) => d.removed).length;
      const card = approvals(r);
      out.closest(".cu__card").replaceWith(card);
      const msg = done === chosen.length ? `Done. ${plural(done, "permission", "permissions")} removed.` : `Solana shows ${done} of ${chosen.length} removed so far. Check again in a minute.`;
      card.querySelector(".cu__fixout").replaceChildren(el("p", "cu__ok", msg, " ", ...sigs.map((s, i) => tx(s, sigs.length > 1 ? `Transaction ${i + 1}` : "View the transaction"))));
      const s = document.querySelector("[data-summary]");
      if (s) s.replaceWith(summary(r));
    } catch (e) {
      const m = String((e && e.message) || e);
      if (/reject|denied|cancel|declined|User/i.test(m)) tell("You didn't approve it, so nothing was sent.");
      else if (/blockhash|expired|too old/i.test(m)) tell("The transaction waited too long and expired before it was sent. Nothing was removed. Try again.");
      else tell(`It didn't go through, and nothing was removed. The wallet said: ${m.length > 200 ? `${m.slice(0, 200)}…` : m}`);
    } finally {
      button.disabled = false;
    }
  }

  /** Polls the server until the approvals are gone (20 reads, 40 s when each one is quick, and
   *  never past a minute and a half): the accounts now clear. */
  async function waitUntilRemoved(addr, chosen) {
    const want = new Set(chosen.map((d) => d.account));
    const end = Date.now() + 90_000;
    for (let i = 0; i < 20 && Date.now() < end; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      try {
        const p = await api("permissions", { address: addr }, 30);
        const still = new Set(p.delegates.map((d) => d.account));
        const gone = new Set([...want].filter((a) => !still.has(a)));
        if (gone.size === want.size) return gone;
        if (i === 19) return gone;
      } catch (_) {}
    }
    return new Set();
  }

  /** The reader's wallet for `addr`: the one connected if it is that wallet, else one they
   *  connect now. Says what's wrong and gives null otherwise. */
  async function walletFor(addr, tell) {
    const NW = window.NeuronWallet;
    if (!NW) {
      tell("The wallet code didn't load. Reload the page and try again.");
      return null;
    }
    let w = NW.current() || (await NW.resume());
    if (!w || w.address !== addr) w = await connect(tell);
    if (!w) return null;
    if (w.address !== addr) {
      tell(`The connected wallet is ${short(w.address)}. Only ${short(addr)} can remove its own permissions, so connect that wallet instead.`);
      return null;
    }
    return w;
  }

  /** Connects a wallet: the only one there, or the one the reader picks. */
  function connect(tell) {
    const NW = window.NeuronWallet;
    const list = NW.choices();
    if (!list.length) {
      const a = el("a", "", "Phantom");
      a.rel = "noopener";
      if (matchMedia("(pointer: coarse)").matches) {
        a.textContent = "Open this page in Phantom";
        a.href = `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`;
        tell(el("p", "", "This browser has no Solana wallet. ", a, " to remove them."));
      } else {
        a.href = "https://phantom.app/download";
        tell(el("p", "", "This browser has no Solana wallet. Install one, such as ", a, ", then reload this page."));
      }
      return Promise.resolve(null);
    }
    if (list.length === 1) {
      tell(`Connecting ${list[0].name}…`);
      return list[0].open().catch(() => (tell("The wallet didn't connect."), null));
    }
    return new Promise((resolve) => {
      const buttons = list.map((c) => {
        const b = el("button", "btn btn--secondary btn--small", c.icon ? Object.assign(document.createElement("img"), { src: c.icon, alt: "", width: 20, height: 20 }) : null, c.name);
        b.type = "button";
        b.addEventListener("click", () => {
          tell(`Connecting ${c.name}…`);
          c.open().then(resolve, () => (tell("The wallet didn't connect."), resolve(null)));
        });
        return b;
      });
      tell(el("p", "", "Pick the wallet to use."), el("div", "cu__choices", ...buttons));
      buttons[0].focus();
    });
  }

  // ---- "check the wallet you have connected" --------------------------------------------------
  const showMine = () => {
    const NW = window.NeuronWallet;
    const w = NW && NW.current();
    mine.textContent = w ? `Check ${short(w.address)}, the wallet you have connected` : "Check the wallet you have connected";
  };
  mine.addEventListener("click", async () => {
    const NW = window.NeuronWallet;
    if (!NW) return;
    pick.hidden = false;
    const tell = (...nodes) => pick.replaceChildren(...nodes.map((n) => (typeof n === "string" ? el("p", "", n) : n)));
    let w = NW.current() || (await NW.resume());
    if (!w) w = await connect(tell);
    if (!w) return;
    pick.hidden = true;
    pick.replaceChildren();
    input.value = w.address;
    check(w.address);
  });
  window.addEventListener("neuron:wallet", showMine);
  if (window.NeuronWallet) window.NeuronWallet.resume().then(showMine);
})();
