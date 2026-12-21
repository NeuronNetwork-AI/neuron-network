// A reader's own terminal: they type, and the language model on Neuron Network answers, each
// word as the chain picks it. The conversation is the reader's own (llm/chats.cjs on the
// terminal service): POST /feed/chat sends a message, GET /feed/chat/events streams the
// conversation. Each browser tab is its own conversation, and a reload picks it up again.
// A model on the list can be kept for wallets that hold NEURON: the reader connects a wallet
// and signs a free message (POST /feed/holder, llm/holders.cjs), and the pass that comes back
// goes with each message to that model.
// Locally the terminal runs on 127.0.0.1:4174 (`npm run terminal -- --model
// smollm2-360m-instruct --reader-terminal`).
(() => {
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const FEED = `${LOCAL ? "http://127.0.0.1:4174" : ""}/feed`;
  const API = `${FEED}/chat`;
  const EXPLORER = "../explorer/?network=live#/";
  const CHAT_KEY = "neuron.cli.chat"; // this tab's conversation (sessionStorage)
  const TYPED_KEY = "neuron.cli.typed"; // what this tab typed, for the arrow keys
  const MODEL_KEY = "neuron.cli.model";
  const PASS_KEY = "neuron.cli.pass"; // this tab's holder pass: { pass, wallet, until }

  const $ = (s, el = document) => el.querySelector(s);
  const log = $("[data-log]");
  const screen = $("[data-screen]");
  const form = $("[data-form]");
  const input = $("[data-input]");
  const sendBtn = $("[data-send]");
  const hint = $("[data-hint]");
  const count = $("[data-count]");
  const pill = $("[data-pill]");
  const pillLabel = $("[data-pill-label]");
  const footState = $("[data-foot-state]");
  const modelBox = $("[data-model-box]");
  const modelPick = $("[data-model]");
  const modelAbout = $("[data-model-about]");
  const modelLine = $("[data-model-line]");

  const store = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch (_) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (_) {} },
    drop: (k) => { try { sessionStorage.removeItem(k); } catch (_) {} },
  };

  let chat = store.get(CHAT_KEY);
  let events = null; // the EventSource for `chat`
  let open = false; // the terminal answered and takes messages
  let busy = false; // a message is on its way or being answered
  let textMax = Number(input.maxLength) || 500;
  const turns = new Map(); // turn number -> its lines on screen
  let models = []; // the models offered for a new chat: { id, name, line, holders? }
  let wanted = null; // a holders' model waiting on the reader to connect a wallet
  let signing = false; // a wallet is being asked to sign in
  let typed = [];
  try { typed = JSON.parse(store.get(TYPED_KEY) || "[]").slice(-50); } catch (_) {}
  let back = -1; // where the arrow keys are in `typed` (-1: not looking back)

  const fmt = (n) => Number(n).toLocaleString("en-US");
  const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
  const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
  const link = (text, hash) => {
    const a = document.createElement("a");
    a.href = EXPLORER + hash;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = text;
    return a;
  };

  // ---- the screen -------------------------------------------------------------------------
  // Each conversation has a pane of its own in the log, so drawing one again (a page that
  // reconnects) leaves the ones before it, and the line that ended them, on screen.
  const newPane = () => {
    const el = document.createElement("div");
    el.className = "pane";
    log.append(el);
    return el;
  };
  let pane = newPane();
  // New lines keep the screen at the bottom only if the reader was already there, so scrolling
  // back to read isn't undone by every word.
  const atBottom = () => screen.scrollTop + screen.clientHeight >= screen.scrollHeight - 48;
  function grow(fn) {
    const stick = atBottom();
    fn();
    if (stick) screen.scrollTop = screen.scrollHeight;
  }
  function add(cls, parts) {
    const el = document.createElement("div");
    el.className = `m ${cls} is-new`;
    if (parts != null) el.append(...[].concat(parts));
    grow(() => pane.append(el));
    setTimeout(() => el.classList.remove("is-new"), 400);
    return el;
  }
  const note = (parts) => add("m--note", parts);
  const error = (parts) => add("m--error", parts);
  const rule = (text) => add("m--rule", text);

  /** A message and the reply under it. */
  function turnLines(text) {
    const you = add("m--you", text);
    const model = add("m--model");
    const body = document.createElement("div");
    body.className = "m__text";
    const work = document.createElement("p");
    work.className = "m__work";
    work.hidden = true;
    const meta = document.createElement("p");
    meta.className = "m__meta";
    meta.hidden = true;
    model.append(body, work, meta);
    return { text, you, model, body, work, meta, turn: null, session: null, started: false };
  }
  function working(t, text) {
    if (!t) return;
    grow(() => {
      t.work.hidden = false;
      t.work.textContent = text;
      t.model.classList.add("writing");
      log.setAttribute("aria-busy", "true");
    });
  }
  function done(t) {
    t.work.hidden = true;
    t.model.classList.remove("writing");
    log.removeAttribute("aria-busy");
  }
  /** Under a finished reply: what it took on chain, each part a link to the explorer. */
  function showMeta(t, ev) {
    const m = t.meta;
    m.textContent = "";
    const blocks = ev.slots ? ev.slots[1] - ev.slots[0] + 1 : 0;
    m.append(`${plural(ev.tokens, "word piece")} · ${plural(ev.steps, "transaction")} · `);
    // A reply from the model lane is one transaction, and its answer is in one block.
    const lane = ev.answerSlot != null;
    if (lane) m.append(link(`answered in block ${ev.answerSlot}`, `block/${ev.answerSlot}`), " · ");
    else if (ev.slots) m.append(link(plural(blocks, "block"), `block/${ev.slots[0]}`), " · ");
    m.append(`${(ev.ms / 1000).toFixed(1)} s`);
    if (ev.session) m.append(" · ", link(`${lane ? "conversation" : "session"} ${short(ev.session)}`, `address/${ev.session}`));
    if (ev.promptTx) m.append(" · ", link("your message", `tx/${ev.promptTx}`));
    if (ev.ended === "limit") {
      const cut = document.createElement("span");
      cut.className = "m__cut";
      cut.textContent = " · cut off at the length limit";
      m.append(cut);
    } else if (ev.ended === "full") m.append(" · the conversation is full");
    m.hidden = false;
  }
  function finish(t, ev) {
    grow(() => {
      t.body.textContent = (ev.reply || "").trim() || "(no reply)";
      done(t);
      showMeta(t, ev);
      if (ev.session) t.session = ev.session;
    });
  }

  // ---- the conversation's events ----------------------------------------------------------
  /** Everything so far, drawn again (a page that connects, or reconnects). */
  function redraw(hello) {
    pane.textContent = "";
    turns.clear();
    if (hello.textMax) textMax = hello.textMax;
    for (const old of hello.turns || []) {
      const t = turnLines(old.text);
      t.turn = old.turn;
      turns.set(old.turn, t);
      finish(t, old);
      t.you.classList.remove("is-new");
      t.model.classList.remove("is-new");
    }
    busy = false;
    const now = hello.now;
    if (now) {
      const t = turnLines(now.text);
      t.turn = now.turn;
      t.session = now.session;
      turns.set(now.turn, t);
      t.body.textContent = now.reply.replace(/^\s+/, "");
      t.started = !!now.reply;
      busy = true;
      working(t, now.state === "waiting" ? waitingText(now.ahead) : now.state === "writing" ? "Writing" : now.state === "reading" ? "Reading your message on chain" : "Starting");
    }
    screen.scrollTop = screen.scrollHeight;
    update();
  }
  const waitingText = (ahead) => (ahead ? `Waiting for the chain · ${plural(ahead, "message")} ahead of yours` : "Waiting for the chain · yours is next");

  function onEvent(ev) {
    const t = ev.turn != null ? turns.get(ev.turn) : null;
    switch (ev.type) {
      case "hello":
        redraw(ev);
        break;
      case "you":
        adopt(ev.turn, ev.text);
        break;
      case "waiting":
        working(t, waitingText(ev.ahead));
        break;
      case "starting":
        working(t, "Starting");
        break;
      case "start":
        if (!t) break;
        t.session = ev.session;
        if (ev.of && ev.kept < ev.of) {
          const n = document.createElement("p");
          n.className = "m__work";
          n.style.animation = "none";
          n.textContent = ev.kept ? `The conversation got too long for the model's memory, so it now remembers your last ${plural(ev.kept, "message")}.` : "The conversation got too long for the model's memory, so it starts again from this message.";
          t.model.insertBefore(n, t.body);
        }
        working(t, "Reading your message on chain");
        break;
      case "work":
        // On the model lane the message was asked in one transaction, and the node writes the reply.
        working(t, ev.lane ? (ev.writing ? "Writing" : "Reading your message") : `${ev.writing ? "Writing" : "Reading your message on chain"} · ${plural(ev.sent, "transaction")}`);
        break;
      case "text":
        if (!t) break;
        grow(() => {
          const text = t.started ? ev.text : ev.text.replace(/^\s+/, "");
          if (text) t.started = true;
          t.body.append(text);
        });
        break;
      case "end":
        if (t) finish(t, ev);
        busy = false;
        update();
        break;
      case "error":
        if (t) {
          done(t);
          t.body.remove();
        }
        error(ev.message);
        busy = false;
        update();
        break;
      case "closed":
        endChat();
        note(ev.message);
        rule("New conversation");
        pane = newPane();
        break;
      case "gone":
        endChat();
        if (turns.size) {
          note("That conversation has ended: it went unused for a long time, or the terminal restarted. Your next message starts a new one.");
          rule("New conversation");
          pane = newPane();
        }
        busy = false;
        update();
        break;
    }
  }

  /** The message the server numbered: the one on screen already, or one sent elsewhere. */
  let sending = null;
  function adopt(turn, text) {
    if (turns.has(turn)) return;
    if (sending && !sending.turn && sending.text === text) {
      sending.turn = turn;
      turns.set(turn, sending);
      return;
    }
    const t = turnLines(text);
    t.turn = turn;
    turns.set(turn, t);
    working(t, "Waiting for the chain");
  }

  function connect() {
    if (events) events.close();
    events = null;
    if (!chat) return;
    events = new EventSource(`${API}/events?chat=${encodeURIComponent(chat)}`);
    const mine = events;
    events.onmessage = (m) => {
      let ev;
      try { ev = JSON.parse(m.data); } catch (_) { return; }
      onEvent(ev);
    };
    events.onerror = () => {
      // The browser tries again by itself; if it has given up (the answer wasn't a stream),
      // try again in a few seconds.
      if (mine.readyState === EventSource.CLOSED && events === mine) setTimeout(() => { if (events === mine) connect(); }, 5000);
    };
  }
  function endChat() {
    chat = null;
    store.drop(CHAT_KEY);
    if (events) events.close();
    events = null;
  }

  // ---- sending ----------------------------------------------------------------------------
  async function sendMessage(text, again = false) {
    // A model kept for holders: a pass first. Without one (the page has said why), what the
    // reader typed stays in the box for when they're signed in.
    const to = chosen();
    let pass = null;
    if (to && to.holders) {
      const p = savedPass() || (await holderPass(to));
      if (!p) {
        if (!input.value) input.value = text;
        update();
        return;
      }
      pass = p.pass;
    }
    busy = true;
    update();
    // A new conversation gets a pane of its own, so what's on screen before its first message
    // (a /help, say) stays when the conversation is drawn.
    if (!chat && pane.childElementCount) pane = newPane();
    const t = turnLines(text);
    sending = t;
    working(t, "Sending");
    let r;
    let body = {};
    try {
      const message = chat ? { chat, text } : { text, ...(to ? { model: to.id } : {}) };
      if (pass) message.pass = pass;
      r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message), signal: AbortSignal.timeout?.(20_000) });
      body = await r.json().catch(() => ({}));
    } catch (_) {
      r = null;
    }
    if (sending === t) sending = null;
    if (!r || !r.ok) {
      done(t);
      t.body.remove();
      busy = false;
      if (r && body.error === "pass" && pass && !again) {
        // The pass ran out (they last a day, and a restart of the terminal ends them): the
        // wallet signs in again and the message goes after it.
        store.drop(PASS_KEY);
        t.you.remove();
        t.model.remove();
        note("Your sign-in has run out, so your wallet is asked again.");
        if (await holderPass(to)) return sendMessage(text, true);
        if (!input.value) input.value = text;
        update();
        return;
      }
      if (r && body.error === "gone" && chat && !again) {
        // The conversation ended on the server (unused too long, or a restart): this message
        // starts a new one.
        endChat();
        t.you.remove();
        t.model.remove();
        note("That conversation had ended, so this message starts a new one.");
        rule("New conversation");
        pane = newPane();
        return sendMessage(text, true);
      }
      if (r && (body.error === "stopped" || body.error === "model")) check();
      error(r ? body.message || "The terminal didn't take that message. Send it again." : "The terminal can't be reached. Check your connection and send it again.");
      if (r && body.error === "none") {
        store.drop(PASS_KEY);
        openOne();
      }
      if (r && r.status === 404 && body.error === "closed") setOpen(false);
      update();
      return;
    }
    if (body.chat !== chat) {
      chat = body.chat;
      store.set(CHAT_KEY, chat);
      connect(); // its hello draws the conversation, this message included
    } else if (!t.turn && !turns.has(body.turn)) {
      t.turn = body.turn;
      turns.set(body.turn, t);
    }
  }

  // ---- the model --------------------------------------------------------------------------
  const chosen = () => models.find((m) => m.id === modelPick.value) || models[0] || null;
  const modelName = () => (chosen() ? chosen().name : "the model");
  // A holders' model may need a minimum in dollars, from a set time: { minUsd, minFrom }.
  const dollars = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
  const minNow = (m) => Boolean(m.minUsd) && (!m.minFrom || Date.parse(m.minFrom) <= Date.now());
  const holdWords = (m) => (minNow(m) ? `at least ${dollars(m.minUsd)} of NEURON` : "NEURON");
  const when = (iso) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;
  const aboutOf = (m) => {
    if (!m) return "";
    if (!m.holders) return m.line;
    const later = m.minUsd && !minNow(m) ? ` (at least ${dollars(m.minUsd)} of it from ${when(m.minFrom)})` : "";
    return `${m.line} For wallets that hold ${holdWords(m)}${later}.`;
  };
  function showModels(list) {
    models = list;
    const keep = modelPick.value || store.get(MODEL_KEY);
    modelPick.textContent = "";
    for (const m of list) modelPick.append(Object.assign(document.createElement("option"), { value: m.id, textContent: m.holders ? `${m.name} · NEURON holders` : m.name }));
    if (list.some((m) => m.id === keep)) modelPick.value = keep;
    modelBox.hidden = list.length < 2;
    modelAbout.textContent = aboutOf(chosen());
    modelLine.hidden = !list.length;
  }
  modelPick.addEventListener("change", () => {
    store.set(MODEL_KEY, modelPick.value);
    modelAbout.textContent = aboutOf(chosen());
    if (chat || turns.size) {
      endChat();
      turns.clear();
      note(`The model won't remember anything from this conversation. A new one starts with ${modelName()}.`);
      rule(`New conversation · ${modelName()}`);
      pane = newPane();
    }
    // A holders' model asks for the wallet straight away, not at the first message.
    const m = chosen();
    if (m && m.holders && !savedPass()) holderPass(m);
    update();
  });
  modelPick.disabled = false;

  // ---- signing in as a holder -------------------------------------------------------------
  const savedPass = () => {
    try {
      const p = JSON.parse(store.get(PASS_KEY) || "null");
      return p && typeof p.pass === "string" && p.until > Date.now() + 60_000 ? p : null;
    } catch (_) {
      return null;
    }
  };
  /** Points a reader who can't use a holders' model at one open to everyone. */
  function openOne() {
    const free = models.find((m) => !m.holders);
    if (free) note(`To talk to a model open to everyone, choose ${free.name} in the Model list.`);
  }
  /**
   * A holder's pass for `m`: the one this tab has, or a new one from the reader's wallet,
   * which signs a message the terminal makes. Null when there's none (the page has said why).
   */
  let asked = null; // the note asking for a wallet, taken away once there is one
  async function holderPass(m) {
    if (signing) return null;
    const W = window.NeuronWallet;
    const wallet = W ? W.current() || (await W.resume()) : null;
    const saved = savedPass();
    if (saved && (!wallet || wallet.address === saved.wallet)) return saved;
    if (asked) asked.remove();
    asked = null;
    if (!wallet) {
      wanted = m;
      const connect = document.createElement("button");
      connect.type = "button";
      connect.className = "again";
      connect.textContent = "Connect a wallet";
      connect.addEventListener("click", () => document.querySelector("[data-nav-connect]")?.click());
      asked = note([`${m.name} is open to wallets that hold ${holdWords(m)}. `, connect, " and it carries on from here. Connecting is free and moves no funds."]);
      return null;
    }
    wanted = null;
    signing = true;
    update();
    try {
      const post = async (body) => {
        try {
          const r = await fetch(`${FEED}/holder`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(20_000) });
          return await r.json();
        } catch (_) {
          return { message: "The terminal can't be reached. Check your connection and try again." };
        }
      };
      const first = await post({ wallet: wallet.address });
      if (!first.sign) return void error(first.message || "Signing in isn't open right now.");
      const asking = note("Approve the message in your wallet. Signing it is free and moves no funds.");
      let signature;
      try {
        signature = await wallet.sign(new TextEncoder().encode(first.sign));
      } catch (_) {
        asking.remove();
        return void error("The wallet didn't sign, so nothing changed.");
      }
      asking.remove();
      const second = await post({ message: first.sign, signature: W.base64(signature) });
      if (!second.pass) {
        error(second.message || "Signing in isn't open right now.");
        if (second.none) openOne();
        return null;
      }
      store.set(PASS_KEY, JSON.stringify({ pass: second.pass, wallet: second.wallet, until: second.until }));
      note(`Signed in as ${short(second.wallet)}, which holds ${second.minUsd ? `at least ${dollars(second.minUsd)} of NEURON` : "NEURON"}. You can talk to ${m.name} now.`);
      return savedPass();
    } finally {
      signing = false;
      update();
    }
  }
  // A reader who chose a holders' model and then connected a wallet carries on.
  window.addEventListener("neuron:wallet", () => {
    const m = wanted && models.find((x) => x.id === wanted.id);
    if (m && window.NeuronWallet && window.NeuronWallet.current()) holderPass(m);
  });

  // ---- commands ---------------------------------------------------------------------------
  function help() {
    const lead = document.createElement("p");
    lead.textContent = "Anything you type that doesn't start with / goes to the model. The commands:";
    const dl = document.createElement("dl");
    dl.className = "help";
    for (const [cmd, what] of [
      ["/new", "Start a new conversation. The model forgets this one."],
      ["/session", "The account on chain that holds this conversation."],
      ["/clear", "Clear the screen. The conversation carries on."],
      ["/help", "This list."],
    ]) {
      const dt = document.createElement("dt");
      dt.textContent = cmd;
      const dd = document.createElement("dd");
      dd.textContent = what;
      dl.append(dt, dd);
    }
    note([lead, dl]);
  }
  function command(line) {
    const cmd = line.trim().split(/\s+/)[0].toLowerCase();
    if (cmd === "/help" || cmd === "/?") return help();
    if (cmd === "/new") {
      if (busy) return tell("Wait for the answer to finish first.", true);
      if (!chat && !turns.size) return note("This is already a new conversation.");
      endChat();
      note("The model won't remember anything from this conversation.");
      rule("New conversation");
      turns.clear();
      pane = newPane();
      return;
    }
    if (cmd === "/session") {
      const last = [...turns.values()].reverse().find((t) => t.session);
      if (!last) return note("There's no session yet. Send a message first.");
      return note([`This conversation is in session `, link(short(last.session), `address/${last.session}`), " on Neuron Network. Every transaction of every reply in it is listed there."]);
    }
    if (cmd === "/clear") {
      if (busy) return tell("Wait for the answer to finish first.", true);
      log.textContent = "";
      turns.clear();
      pane = newPane();
      return;
    }
    note([`There's no command called ${cmd}. Type `, kbd("/help"), " for the list."]);
  }
  const kbd = (text) => {
    const k = document.createElement("kbd");
    k.textContent = text;
    return k;
  };

  // ---- the prompt line --------------------------------------------------------------------
  function tell(text, isError = false) {
    hint.textContent = "";
    hint.append(...[].concat(text));
    hint.classList.toggle("is-error", isError);
  }
  let checked = false; // whether the terminal has been asked yet
  function update() {
    input.disabled = !open;
    sendBtn.disabled = !open || busy || signing || !input.value.trim() || input.value.length > textMax;
    input.placeholder = !open && checked ? "Not open right now" : busy ? "The model is answering…" : "Ask the model something";
    modelPick.disabled = busy || signing;
    if (open && !models.length && checked) input.placeholder = "No model is running right now";
    const n = input.value.length;
    count.textContent = n > textMax - 100 ? `${n}/${textMax}` : "";
    count.classList.toggle("is-over", n > textMax);
    if (open && !hint.classList.contains("is-error")) tell(busy ? "" : "Enter sends · /help lists the commands");
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    // Spaces collapsed the way the terminal collapses them, so the line on screen is the one it numbers.
    const text = input.value.replace(/\s+/g, " ").trim();
    if (!open || !text) return;
    tell("");
    hint.classList.remove("is-error");
    if (typed[typed.length - 1] !== text) typed.push(text);
    typed = typed.slice(-50);
    store.set(TYPED_KEY, JSON.stringify(typed));
    back = -1;
    if (text.startsWith("/")) {
      input.value = "";
      command(text);
      update();
      return;
    }
    if (busy) return tell("Wait for the answer to your last message.", true);
    if (text.length > textMax) return tell(`A message can be up to ${textMax} characters.`, true);
    input.value = "";
    sendMessage(text);
  });
  input.addEventListener("input", () => {
    if (hint.classList.contains("is-error")) hint.classList.remove("is-error");
    update();
  });
  // The arrow keys bring back what was typed before, as in a terminal.
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      input.value = "";
      back = -1;
      update();
      return;
    }
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || !typed.length) return;
    if (e.key === "ArrowUp") back = back < 0 ? typed.length - 1 : Math.max(0, back - 1);
    else back = back < 0 ? -1 : back + 1 >= typed.length ? -1 : back + 1;
    e.preventDefault();
    input.value = back < 0 ? "" : typed[back];
    update();
    requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
  });

  // ---- whether the terminal is open -------------------------------------------------------
  function setOpen(isOpen, state) {
    const was = open;
    open = isOpen;
    checked = true;
    if (!isOpen) bringing(false);
    pill.classList.toggle("is-live", isOpen);
    pill.classList.toggle("is-down", state === "down");
    pillLabel.textContent = isOpen ? "Live" : state === "down" ? "Can't reach it" : "Closed";
    if (!isOpen) {
      const story = document.createElement("a");
      story.href = "../story/";
      story.textContent = "live story";
      const again = document.createElement("button");
      again.type = "button";
      again.className = "again";
      again.textContent = "Try again";
      again.addEventListener("click", () => {
        tell(waiting("Connecting to the model…"));
        check();
      });
      tell(state === "down" ? ["The terminal can't be reached right now. This page keeps trying. ", again] : ["The terminal isn't open right now. The ", story, " is still running."], state === "down");
    }
    else if (!was) tell("");
    update();
    if (isOpen && !was && matchMedia("(pointer: fine)").matches) input.focus();
  }
  const waiting = (text) => Object.assign(document.createElement("span"), { className: "wait", textContent: text });
  // A conversation from before is on its way back: one line where it will be, for ten seconds
  // at most. Its hello draws over it (redraw).
  let back10 = null;
  function bringing(on) {
    clearTimeout(back10);
    if (!on) return pane.querySelector(".m--back")?.remove();
    const el = note(waiting("Bringing back your conversation…"));
    el.classList.add("m--back");
    back10 = setTimeout(() => {
      if (el.isConnected) el.textContent = "Your last conversation didn't load. It may have ended.";
    }, 10_000);
  }
  async function check() {
    try {
      const r = await fetch(API, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
      const body = await r.json().catch(() => ({}));
      if (r.ok) {
        setOpen(true);
        if (body.textMax) textMax = body.textMax;
        showModels(body.models || []);
        footState.textContent = `${models.length > 1 ? `${models.length} models` : modelName()} on Neuron Network · ${body.writing ? `${plural(body.writing, "reply", "replies")} being written` : "nobody waiting"}${body.waiting ? `, ${fmt(body.waiting)} waiting` : ""}`;
      } else if (r.status === 404) {
        setOpen(false, "closed");
        footState.textContent = "";
      } else setOpen(open);
    } catch (_) {
      setOpen(false, "down");
      footState.textContent = "";
    }
  }

  footState.textContent = "Models on Neuron Network";
  if (chat) bringing(true);
  check().then(() => { if (chat) connect(); });
  setInterval(() => { if (!document.hidden) check(); }, 20_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
})();
