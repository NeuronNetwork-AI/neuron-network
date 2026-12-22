// A reader's own conversation with the language models on Neuron Network: they type, and the
// model they chose answers on chain. The conversation is the reader's own (apps/terminal/chat/chats.cjs on the
// terminal service): POST /feed/chat sends a message, GET /feed/chat/events streams the
// conversation. Each browser tab is its own conversation, and a reload picks it up again.
// A model on the list can be kept for wallets that hold NEURON: the reader connects a wallet
// and signs a free message (POST /feed/holder, apps/terminal/access/holders.cjs), and the pass that comes back
// goes with each message to that model.
//
// The page is laid out the way chat apps are (index.html): a menu on the left with recent
// conversations, which this browser keeps (the server forgets a conversation after a while
// unused, or when it restarts, so a recent one may only be read again), and the conversation
// on the right. "Terminal" at the top sets the same conversation the way a terminal does.
// Under each reply, "On chain" opens what it took on the chain.
//
// Where the terminal has private answers on (GET /feed/private, apps/terminal/private), a
// Private switch under the box sends the next messages there instead (POST /feed/private):
// each is answered on its own, by two machines the team approved, and isn't written on the
// chain. Its answer comes back with a receipt the reader can copy, to prove the answer later.
// Nothing of a private message is kept in this browser.
//
// Locally the terminal runs on 127.0.0.1:4174 (`npm run terminal -- --model
// smollm2-360m-instruct --reader-terminal`).
(() => {
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const ORIGIN = LOCAL ? "http://127.0.0.1:4174" : "";
  const FEED = `${ORIGIN}/feed`;
  const API = `${FEED}/chat`;
  const INFO = `${ORIGIN}/rpc/info`; // the live story's latest lines and blocks, for the home page's cards
  const EXPLORER = "../explorer/?network=live#/";
  // This tab's (sessionStorage):
  const CHAT_KEY = "neuron.cli.chat"; // conversation
  const CHAT_MODEL_KEY = "neuron.cli.chatModel"; // the model that conversation is with
  const TYPED_KEY = "neuron.cli.typed"; // what was typed, for the arrow keys
  const MODEL_KEY = "neuron.cli.model"; // the model chosen for the next conversation
  const PASS_KEY = "neuron.cli.pass"; // holder pass: { pass, wallet, until, minUsd }
  // This browser's (localStorage):
  const RECENTS_KEY = "neuron.cli.recents"; // recent conversations: [{ id, title, model, name, at, turns }]
  const RAIL_KEY = "neuron.cli.rail"; // "1": the menu folded to icons
  const RECENTS_MAX = 7; // groups of seven or fewer (docs/brand/README.md, Miller's law)
  const TURNS_KEPT = 40; // what the terminal itself keeps of a conversation (chats.cjs keepTurns)

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $("[data-app]");
  const side = $("[data-side]");
  const scrim = $("[data-scrim]");
  const log = $("[data-log]");
  const screen = $("[data-screen]");
  const homeSlot = $("[data-home-slot]");
  const dockSlot = $("[data-dock-slot]");
  const form = $("[data-form]");
  const input = $("[data-input]");
  const sendBtn = $("[data-send]");
  const slash = $("[data-slash]");
  const cmds = $("[data-cmds]");
  const hint = $("[data-hint]");
  const count = $("[data-count]");
  const pill = $("[data-pill]");
  const pillLabel = $("[data-pill-label]");
  const liveMini = $("[data-live-mini]");
  const liveMiniLabel = $("[data-live-mini-label]");
  const modelsMenu = $("[data-models-menu]");
  const titleEl = $("[data-title]");
  const publicEl = $("[data-public]");
  const fold = $("[data-fold]");
  const menuBtn = $("[data-menu]");
  const recentsBox = $("[data-recents-box]");
  const recentsList = $("[data-recents]");
  const walletCard = $("[data-wallet-card]");
  const walletIcon = $("[data-wallet-icon]");
  const receipt = $("[data-receipt]");
  const receiptBody = $("[data-receipt-body]");
  const receiptHead = $("#receipt-h");
  const dialog = $("[data-wallet]");
  const wTitle = $("[data-wallet-title]");
  const wLede = $("[data-wallet-lede]");
  const wList = $("[data-wallet-list]");
  const wStatus = $("[data-wallet-status]");
  const wFoot = $("[data-wallet-foot]");
  const wFree = $("[data-wallet-free]");
  const storyShow = $("[data-story-show]");
  const modelsShow = $("[data-models-show]");
  const modelsCount = $("[data-models-count]");
  const blocksShow = $("[data-blocks]");
  const blockNo = $("[data-block-no]");
  const privateBtn = $("[data-private]");
  const noteEl = $("[data-note]");
  const PUBLIC_NOTE = noteEl.textContent;
  const PRIVATE_NOTE = "Private: this message and its answer aren't written on the chain. Two machines the team approved write the answer, and you get a receipt for it.";

  const keep = (area) => ({
    get: (k) => { try { return area().getItem(k); } catch (_) { return null; } },
    set: (k, v) => { try { area().setItem(k, v); } catch (_) {} },
    drop: (k) => { try { area().removeItem(k); } catch (_) {} },
  });
  const store = keep(() => sessionStorage);
  const saved = keep(() => localStorage);

  let chat = store.get(CHAT_KEY);
  let chatModel = store.get(CHAT_MODEL_KEY) || null;
  let events = null; // the EventSource for `chat`
  let open = false; // the terminal answered and takes messages
  let busy = false; // a message is on its way or being answered
  let privateOpen = false; // the terminal answers private messages (GET /feed/private)
  let privateOn = false; // the reader turned Private on: the next messages go there
  let textMax = Number(input.maxLength) || 500;
  const turns = new Map(); // turn number -> its lines on screen
  let models = []; // the models offered for a new chat: { id, name, line, holders?, minUsd?, minFrom? }
  let picked = null; // the model the page last applied (pickModel)
  let signing = false; // a wallet is being asked to sign in
  let typed = [];
  try { typed = JSON.parse(store.get(TYPED_KEY) || "[]").slice(-50); } catch (_) {}
  let back = -1; // where the arrow keys are in `typed` (-1: not looking back)

  const fmt = (n) => Number(n || 0).toLocaleString("en-US");
  const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
  const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
  const secs = (ms) => (Number(ms || 0) / 1000).toFixed(1);
  const isPhone = () => matchMedia("(max-width: 760px)").matches;
  const finePointer = () => matchMedia("(pointer: fine)").matches;
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(name, cls) {
    const ns = "http://www.w3.org/2000/svg";
    const s = document.createElementNS(ns, "svg");
    s.setAttribute("aria-hidden", "true");
    if (cls) s.setAttribute("class", cls);
    const u = document.createElementNS(ns, "use");
    u.setAttribute("href", `#i-${name}`);
    s.append(u);
    return s;
  }
  const explorerUrl = (hash) => new URL(EXPLORER + hash, location.href).href;
  const link = (text, hash) => {
    const a = el("a", "", text);
    a.href = EXPLORER + hash;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  };

  // ---- the screen -------------------------------------------------------------------------
  // Each conversation has a pane of its own in the log, so drawing one again (a page that
  // reconnects) leaves the ones before it, and the line that ended them, on screen.
  const newPane = () => {
    const p = el("div", "pane");
    log.append(p);
    return p;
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
    const m = el("div", `m ${cls} is-new`);
    if (parts != null) m.append(...[].concat(parts));
    grow(() => pane.append(m));
    setTimeout(() => m.classList.remove("is-new"), 400);
    if (app.classList.contains("is-home")) layout();
    return m;
  }
  const note = (parts) => add("m--note", parts);
  const error = (parts) => add("m--error", parts);
  const rule = (text) => add("m--rule", text);
  function clearScreen() {
    closeReceipt(false);
    log.textContent = "";
    turns.clear();
    pane = newPane();
    layout();
  }

  /**
   * Home (nothing said, no conversation) shows the large box under "What do you want to ask?";
   * otherwise the box sits under the conversation.
   */
  function layout() {
    const home = !chat && !log.querySelector(".m");
    app.classList.toggle("is-home", home);
    const slot = home ? homeSlot : dockSlot;
    if (form.parentElement !== slot) {
      const had = document.activeElement === input;
      closeCmds();
      slot.append(form);
      if (had) input.focus();
      fit();
    }
    setTitle();
  }
  /** The conversation's name at the top: its first message. */
  function setTitle() {
    const r = chat ? recents().find((x) => x.id === chat) : null;
    // A private message never names the page: the title is a message on chain.
    const first = [...pane.querySelectorAll(".m--you")].find((m) => !m.classList.contains("m--private"));
    const text = app.classList.contains("is-home") ? "" : (r && r.title) || (first ? first.textContent : "");
    titleEl.textContent = text;
    titleEl.hidden = !text;
    publicEl.hidden = !text;
  }

  const nameOf = (id, fallback = "The model") => (models.find((m) => m.id === id) || {}).name || fallback;

  /** A message and the reply under it. */
  function turnLines(text, modelId = chatModel || picked, fallbackName) {
    const you = add("m--you", text);
    const model = add("m--model");
    const mark = Object.assign(el("img", "m__mark"), { src: "../brand/neuron-mark.png", alt: "", width: 215, height: 202 });
    const main = el("div", "m__main");
    const name = nameOf(modelId, fallbackName);
    const who = el("p", "m__who", name);
    const body = el("div", "m__text");
    const work = el("p", "m__work");
    work.hidden = true;
    const acts = el("div", "m__acts");
    acts.hidden = true;
    main.append(who, body, work, acts);
    model.append(mark, main);
    return { text, you, model, body, work, acts, chain: null, name, turn: null, session: null, started: false, ev: null };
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
  function actButton(name, label, fn) {
    const b = el("button", "icon-btn m__act");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.title = label;
    b.append(icon(name));
    b.addEventListener("click", () => fn(b));
    return b;
  }
  /** Under a finished reply: a button that opens what it took on chain (openReceipt). */
  function showActs(t, ev) {
    const a = t.acts;
    a.textContent = "";
    const chain = el("button", "m__chain");
    chain.type = "button";
    chain.setAttribute("aria-expanded", "false");
    chain.setAttribute("aria-controls", "receipt");
    chain.append(icon("check", "ok"), el("b", "", "On chain"), el("span", "", plural(ev.steps, "transaction")), el("span", "m__chain-time", `· ${secs(ev.ms)} s`), icon("right", "go"));
    chain.addEventListener("click", () => (receiptOf === t ? closeReceipt() : openReceipt(t)));
    t.chain = chain;
    a.append(actButton("copy", "Copy the reply", (b) => copy(t.body.textContent, b)), actButton("again", "Ask again", () => askAgain(t)), chain);
    if (ev.ended === "limit") a.append(el("span", "m__cut", "Cut off at the length limit"));
    else if (ev.ended === "full") a.append(el("span", "m__cut", "The conversation is full"));
    a.hidden = false;
  }
  function finish(t, ev) {
    grow(() => {
      t.ev = ev;
      t.body.textContent = (ev.reply || "").trim() || "(no reply)";
      done(t);
      showActs(t, ev);
      if (ev.session) t.session = ev.session;
    });
  }
  function copy(text, b) {
    const said = (ok) => {
      b.replaceChildren(icon(ok ? "check" : "copy"));
      b.classList.toggle("is-done", ok);
      b.setAttribute("aria-label", ok ? "Copied" : "Copy the reply");
      setTimeout(() => {
        b.replaceChildren(icon("copy"));
        b.classList.remove("is-done");
        b.setAttribute("aria-label", "Copy the reply");
      }, 1500);
    };
    if (!navigator.clipboard) return said(false);
    navigator.clipboard.writeText(text).then(() => said(true), () => said(false));
  }
  function askAgain(t) {
    if (!open) return;
    if (busy) return tell("Wait for the answer to finish first.", true);
    sendMessage(t.text);
  }

  // ---- recent conversations, kept in this browser -----------------------------------------
  function recents() {
    try {
      const list = JSON.parse(saved.get(RECENTS_KEY) || "[]");
      return Array.isArray(list) ? list.filter((r) => r && typeof r.id === "string" && typeof r.title === "string" && Array.isArray(r.turns)) : [];
    } catch (_) {
      return [];
    }
  }
  function saveRecents(list) {
    list.sort((a, b) => (b.at || 0) - (a.at || 0));
    saved.set(RECENTS_KEY, JSON.stringify(list.slice(0, RECENTS_MAX)));
    renderRecents();
  }
  const keptTurn = (t) => ({ turn: t.turn, text: t.text, reply: t.reply, tokens: t.tokens, steps: t.steps, slots: t.slots, ms: t.ms, ended: t.ended, session: t.session, promptTx: t.promptTx, answerSlot: t.answerSlot });
  function startRecent(id, title, model) {
    const list = recents().filter((r) => r.id !== id);
    list.push({ id, title: title.slice(0, 120), model, name: nameOf(model, ""), at: Date.now(), turns: [] });
    saveRecents(list);
  }
  /** A finished turn (from the conversation's events), or all of them (from its hello). */
  function keepTurns(id, finished, firstText) {
    const list = recents();
    let r = list.find((x) => x.id === id);
    if (!r) {
      // A conversation this browser hasn't listed yet (one from before this list existed).
      if (!firstText) return;
      r = { id, title: firstText.slice(0, 120), model: chatModel, name: nameOf(chatModel, ""), at: Date.now(), turns: [] };
      list.push(r);
    }
    for (const t of finished) {
      const i = r.turns.findIndex((x) => x.turn === t.turn);
      if (i >= 0) r.turns[i] = keptTurn(t);
      else r.turns.push(keptTurn(t));
    }
    r.turns = r.turns.sort((a, b) => a.turn - b.turn).slice(-TURNS_KEPT);
    r.at = Date.now();
    saveRecents(list);
  }
  function renderRecents() {
    const list = recents();
    recentsBox.hidden = !list.length;
    recentsList.textContent = "";
    for (const r of list) {
      const b = el("button", "", r.title);
      b.type = "button";
      b.title = r.title;
      b.setAttribute("aria-current", String(r.id === chat));
      b.addEventListener("click", () => openRecent(r.id));
      const li = el("li");
      li.append(b);
      recentsList.append(li);
    }
  }
  /** A recent conversation: what this browser kept of it at once, then the terminal's own copy
   *  if it still has the conversation (its hello), or a line saying it has ended. */
  function openRecent(id) {
    closeDrawer();
    const r = recents().find((x) => x.id === id);
    if (!r || r.id === chat) return;
    if (sending) return tell("Wait a moment: your last message is still being sent.", true);
    endChat();
    busy = false;
    clearScreen();
    if (models.some((m) => m.id === r.model)) setPick(r.model);
    chatModel = r.model || null;
    for (const old of r.turns) {
      const t = turnLines(old.text, r.model, r.name || undefined);
      t.turn = old.turn;
      turns.set(old.turn, t);
      finish(t, old);
      t.you.classList.remove("is-new");
      t.model.classList.remove("is-new");
    }
    chat = r.id;
    store.set(CHAT_KEY, chat);
    store.set(CHAT_MODEL_KEY, chatModel || "");
    renderRecents();
    layout();
    screen.scrollTop = screen.scrollHeight;
    connect();
    update();
  }
  $("[data-recents-clear]").addEventListener("click", () => {
    saved.drop(RECENTS_KEY);
    renderRecents();
    setTitle();
  });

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
    const first = (hello.turns && hello.turns[0]) || now;
    if (hello.chat) keepTurns(hello.chat, hello.turns || [], first ? first.text : "");
    layout();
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
          const n = el("p", "m__work is-still", ev.kept ? `The conversation got too long for the model's memory, so it now remembers your last ${plural(ev.kept, "message")}.` : "The conversation got too long for the model's memory, so it starts again from this message.");
          t.body.before(n);
        }
        working(t, "Reading your message on chain");
        break;
      case "work":
        // On the model lane the message was asked in one transaction, and the node writes the reply.
        // Once its words are coming, it's being written.
        if (t && t.started) working(t, ev.lane ? "Writing" : `Writing · ${plural(ev.sent, "transaction")}`);
        else working(t, ev.lane ? (ev.writing ? "Writing" : "Reading your message") : `${ev.writing ? "Writing" : "Reading your message on chain"} · ${plural(ev.sent, "transaction")}`);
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
        if (t) {
          finish(t, ev);
          if (chat) keepTurns(chat, [{ ...ev, text: t.text }]);
        }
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
        busy = false;
        update();
        break;
      case "gone":
        endChat();
        if (turns.size) {
          note("That conversation has ended: it went unused for a long time, or the terminal restarted. Your next message starts a new one.");
          rule("New conversation");
          pane = newPane();
        } else bringing(false);
        busy = false;
        layout();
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
    chatModel = null;
    store.drop(CHAT_KEY);
    store.drop(CHAT_MODEL_KEY);
    if (events) events.close();
    events = null;
    renderRecents();
  }
  /** "New conversation": the screen is cleared; the last one stays under Recents. */
  function newConversation() {
    closeDrawer();
    if (sending) return tell("Wait a moment: your last message is still being sent.", true);
    if (chat || log.querySelector(".m")) {
      endChat();
      busy = false;
      clearScreen();
      tell("");
      update();
    }
    if (finePointer() && !input.disabled) input.focus();
  }

  // ---- sending ----------------------------------------------------------------------------
  async function sendMessage(text, again = false) {
    // A model kept for holders: a pass first. Without one (the wallet window says why), what the
    // reader typed stays in the box for when they're signed in.
    const to = chat ? models.find((m) => m.id === chatModel) || chosen() : chosen();
    let pass = null;
    if (to && to.holders) {
      const p = await holderPass(to);
      if (!p) {
        if (!input.value) input.value = text;
        fit();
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
    const t = turnLines(text, chat ? chatModel : to && to.id);
    sending = t;
    working(t, "Sending");
    let r;
    let body = {};
    try {
      const message = chat ? { chat, text } : { text, ...(to ? { model: to.id } : {}) };
      if (pass) message.pass = pass;
      r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message), signal: AbortSignal.timeout?.(75_000) });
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
        fit();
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
        renderWallet();
        openOne();
      }
      if (r && r.status === 404 && body.error === "closed") setOpen(false);
      update();
      return;
    }
    if (body.chat !== chat) {
      chat = body.chat;
      chatModel = to ? to.id : null;
      store.set(CHAT_KEY, chat);
      store.set(CHAT_MODEL_KEY, chatModel || "");
      startRecent(chat, text, chatModel);
      setTitle();
      connect(); // its hello draws the conversation, this message included
    } else if (!t.turn && !turns.has(body.turn)) {
      t.turn = body.turn;
      turns.set(body.turn, t);
    }
  }

  // ---- private messages -------------------------------------------------------------------
  function setPrivate(on) {
    privateOn = on && privateOpen;
    privateBtn.setAttribute("aria-checked", String(privateOn));
    noteEl.textContent = privateOn ? PRIVATE_NOTE : PUBLIC_NOTE;
    update();
  }
  privateBtn.addEventListener("click", () => setPrivate(!privateOn));
  async function checkPrivate() {
    try {
      const r = await fetch(`${FEED}/private`, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
      const body = await r.json().catch(() => ({}));
      privateOpen = r.ok && body.open === true;
    } catch (_) {
      privateOpen = false;
    }
    privateBtn.hidden = !privateOpen;
    if (!privateOpen && privateOn) setPrivate(false);
  }
  /** What the reader keeps to prove a private answer later: the receipt, its salt, the message
   *  and the answer (POST /feed/private/check takes it as it is). */
  const proofOf = (text, body) => JSON.stringify({ receipt: body.receipt.id, salt: body.salt, prompt: text, answer: body.reply, tokens: body.tokens, model: body.receipt.model, machines: body.receipt.machines });
  async function sendPrivate(text) {
    const to = chosen();
    busy = true;
    update();
    const t = turnLines(text, to && to.id);
    t.you.classList.add("m--private");
    setTitle();
    working(t, "Two approved machines are writing the answer");
    let r;
    let body = {};
    try {
      r = await fetch(`${FEED}/private`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, model: to ? to.id : null }), signal: AbortSignal.timeout?.(180_000) });
      body = await r.json().catch(() => ({}));
    } catch (_) {
      r = null;
    }
    busy = false;
    done(t);
    if (!r || !r.ok) {
      t.body.remove();
      error(r ? body.message || "The terminal didn't take that message. Send it again." : "The terminal can't be reached. Check your connection and send it again.");
      if (r && r.status === 404) checkPrivate();
      update();
      return;
    }
    grow(() => {
      t.body.textContent = (body.reply || "").trim() || "(no reply)";
      t.acts.textContent = "";
      const keepIt = el("button", "m__chain");
      keepIt.type = "button";
      keepIt.title = "Copy the receipt, to prove this answer later";
      const said = el("span", "", "Copy the receipt");
      keepIt.append(icon("lock", "ok"), el("b", "", "Private, not on chain"), said);
      keepIt.addEventListener("click", () => {
        const shown = (words) => {
          said.textContent = words;
          setTimeout(() => (said.textContent = "Copy the receipt"), 1500);
        };
        if (!navigator.clipboard) return shown("Couldn't copy it");
        navigator.clipboard.writeText(proofOf(text, body)).then(() => shown("Receipt copied"), () => shown("Couldn't copy it"));
      });
      t.acts.append(actButton("copy", "Copy the reply", (b) => copy(t.body.textContent, b)), keepIt);
      if (!body.receipt.recorded) t.acts.append(el("span", "m__cut", "Its receipt couldn't be kept, so it can't be checked later"));
      t.acts.hidden = false;
    });
    update();
  }

  // ---- the model --------------------------------------------------------------------------
  const chosen = () => models.find((m) => m.id === picked) || models[0] || null;
  const modelName = () => (chosen() ? chosen().name : "the model");
  // A holders' model may need a minimum in dollars, from a set time: { minUsd, minFrom }.
  const dollars = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
  const minNow = (m) => Boolean(m.minUsd) && (!m.minFrom || Date.parse(m.minFrom) <= Date.now());
  const when = (iso) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;
  // What a wallet has to hold, as one or two sentences.
  const ruleWords = (m) => {
    if (!m.minUsd) return "Your wallet only has to hold NEURON.";
    const keep = `${dollars(m.minUsd)} of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.`;
    return minNow(m) ? `Hold ${keep}` : `Your wallet only has to hold NEURON. From ${when(m.minFrom)}, hold ${keep}`;
  };
  const aboutOf = (m) => {
    if (!m) return "";
    if (!m.holders) return m.line;
    return `${m.line} It costs nothing to use. ${ruleWords(m)}`;
  };
  const holdersModel = () => models.find((m) => m.holders) || null;
  function showModels(list) {
    models = list;
    const want = picked || new URLSearchParams(location.search).get("model") || store.get(MODEL_KEY);
    picked = list.some((m) => m.id === want) ? want : list.length ? list[0].id : null;
    renderPick();
    renderModelsCard();
    renderWallet();
    if (!modelsMenu.hidden) renderModelsMenu();
    update();
  }
  /** Shows `id` as the chosen model, with nothing else (a recent conversation being opened). */
  function setPick(id) {
    picked = id;
    store.set(MODEL_KEY, id);
    renderPick();
  }
  /** The reader chose model `id`: a conversation with another model ends, and a holders'
   *  model asks for the wallet straight away, not at the first message. */
  function pickModel(id) {
    if (!models.some((m) => m.id === id)) return;
    const was = picked;
    setPick(id);
    if (id !== was && (chat || turns.size)) {
      endChat();
      turns.clear();
      closeReceipt(false);
      note(`The model won't remember anything from this conversation. A new one starts with ${modelName()}.`);
      rule(`New conversation · ${modelName()}`);
      pane = newPane();
      layout();
    }
    const m = chosen();
    if (m && m.holders && !savedPass()) holderPass(m);
    update();
  }
  function renderPick() {
    const m = chosen();
    for (const n of $$("[data-pick-name]")) n.textContent = m ? m.name : "Models";
    for (const n of $$("[data-pick-tag]")) n.textContent = m ? (m.holders ? "NEURON holders" : "Open to everyone") : "";
  }
  const tagOf = (m) => {
    const t = el("span", `tag ${m.holders ? "tag--held" : "tag--open"}`);
    if (m.holders) t.append(icon("lock"), "NEURON holders");
    else t.textContent = "Open to everyone";
    return t;
  };
  function renderModelsCard() {
    modelsShow.textContent = "";
    for (const m of models.slice(0, 3)) {
      const row = el("span");
      row.append(el("span", "", m.name), el("span", m.holders ? "is-held" : "is-open", m.holders ? "holders" : "open"));
      modelsShow.append(row);
    }
    if (!models.length) modelsShow.append(el("span", "card__faint", "Models on the chain"));
    modelsCount.textContent = models.length ? `${models.length} on the chain` : "";
  }

  // The models' menu, from the model's name in the box (or the top bar on a phone), the menu's
  // "Models" and the home page's card.
  let menuFrom = null;
  const visiblePick = () => $$("[data-pick]").find((b) => b.offsetParent !== null) || null;
  function renderModelsMenu() {
    modelsMenu.textContent = "";
    modelsMenu.append(el("p", "menu__label", "Models on Neuron Network"));
    const W = window.NeuronWallet;
    for (const m of models) {
      const on = m.id === picked;
      const b = el("button", "menu__model");
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", String(on));
      const name = el("span", "menu__name");
      name.append(el("span", "", m.name), tagOf(m));
      const right = el("span", "menu__right");
      if (on) right.append(icon("check"));
      else if (m.holders && !savedPass()) right.append(el("span", "menu__connect", W && W.current() ? "Sign in" : "Connect wallet"));
      b.append(name, right, el("span", "menu__about", aboutOf(m)));
      b.addEventListener("click", () => {
        closeModels(true);
        if (m.id !== picked) pickModel(m.id);
        else if (m.holders && !savedPass()) holderPass(m);
      });
      modelsMenu.append(b);
    }
    modelsMenu.append(el("div", "menu__rule"), el("p", "menu__foot", "Switching starts a new conversation."));
  }
  function placeModels() {
    if (!menuFrom) return;
    const r = menuFrom.getBoundingClientRect();
    const w = modelsMenu.offsetWidth;
    const h = modelsMenu.offsetHeight;
    const left = isPhone() ? (innerWidth - w) / 2 : Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    modelsMenu.style.left = `${left}px`;
    if (r.bottom + 8 + h <= innerHeight - 8 || r.top < h + 16) {
      modelsMenu.style.top = `${r.bottom + 8}px`;
      modelsMenu.style.bottom = "auto";
    } else {
      modelsMenu.style.top = "auto";
      modelsMenu.style.bottom = `${innerHeight - r.top + 8}px`;
    }
  }
  function openModels() {
    if (!models.length) return;
    closeCmds();
    closeDrawer();
    menuFrom = visiblePick();
    if (!menuFrom || menuFrom.disabled) {
      if (busy) tell("You can switch model once this reply is written.", true);
      return;
    }
    renderModelsMenu();
    modelsMenu.hidden = false;
    placeModels();
    menuFrom.setAttribute("aria-expanded", "true");
    (modelsMenu.querySelector('[aria-checked="true"]') || modelsMenu.querySelector(".menu__model")).focus();
  }
  function closeModels(focusBack = false) {
    if (modelsMenu.hidden) return;
    modelsMenu.hidden = true;
    for (const b of $$("[data-pick]")) b.setAttribute("aria-expanded", "false");
    if (focusBack && menuFrom) menuFrom.focus();
    menuFrom = null;
  }
  for (const b of $$("[data-pick]")) b.addEventListener("click", () => (modelsMenu.hidden ? openModels() : closeModels(true)));
  for (const b of $$("[data-open-models]")) b.addEventListener("click", openModels);
  modelsMenu.addEventListener("keydown", (e) => {
    const items = $$(".menu__model", modelsMenu);
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeModels(true);
    } else if (e.key === "Tab") closeModels(false);
  });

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
    if (free) note(`To talk to a model open to everyone, choose ${free.name} in the model list.`);
  }
  /** Says something about the wallet where the reader is looking: in the conversation, or under
   *  the box when there's none yet. */
  function announce(text) {
    if (log.querySelector(".m")) note(text);
    else tell(text, false, true);
  }
  /**
   * A holder's pass for `m`: the one this tab has, or a new one from the reader's wallet, which
   * signs a message the terminal makes (the wallet window, openWallet). Resolves to null if the
   * reader closes that window without one.
   */
  let passWait = null;
  function holderPass(m) {
    const W = window.NeuronWallet;
    const w = W && W.current();
    const p = savedPass();
    if (p && (!w || w.address === p.wallet)) return Promise.resolve(p);
    if (passWait) {
      if (!dialog.open) openWallet(m);
      return passWait.promise;
    }
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    passWait = { promise, resolve };
    openWallet(m);
    return promise;
  }
  function settlePass(p) {
    if (!passWait) return;
    const w = passWait;
    passWait = null;
    w.resolve(p);
  }

  let walletFor = null; // the holders' model the wallet window is about
  let connecting = false;
  function wSay(text, isError = false) {
    wStatus.textContent = text;
    wStatus.classList.toggle("is-error", isError);
  }
  function openWallet(m) {
    walletFor = m || holdersModel();
    closeModels(false);
    closeDrawer();
    const free = models.find((x) => !x.holders);
    wTitle.textContent = walletFor ? `Talk to ${walletFor.name}` : "Connect a wallet";
    wLede.textContent = walletFor ? `${walletFor.name} costs nothing to use. ${ruleWords(walletFor)} Connect yours and approve one message, and the terminal checks what it holds.` : "Connect a Solana wallet and approve one message.";
    wFree.textContent = free ? free.name : "";
    wFoot.hidden = !(walletFor && free);
    wSay("");
    if (!dialog.open) dialog.showModal();
    const W = window.NeuronWallet;
    const w = W && W.current();
    if (w) {
      showSigning(w);
      signIn(w);
      return;
    }
    listWallets();
    // A wallet that already trusts this site connects again without asking, and goes on to sign.
    if (W) W.resume().then((again) => { if (again && dialog.open && !signing && !connecting) { showSigning(again); signIn(again); } });
  }
  function listWallets(tries = 0) {
    wList.textContent = "";
    const W = window.NeuronWallet;
    const list = W ? W.choices() : [];
    if (!list.length) {
      // Wallets announce themselves a moment after the page loads.
      if (tries < 5) {
        wList.append(el("p", "wallet__none wait", "Looking for wallets in this browser…"));
        setTimeout(() => { if (dialog.open && !signing && !connecting) listWallets(tries + 1); }, 250);
        return;
      }
      const p = el("p", "wallet__none");
      const a = el("a");
      a.rel = "noopener";
      if (matchMedia("(pointer: coarse)").matches) {
        a.textContent = "Open this page in Phantom";
        a.href = `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`;
        p.append("This browser has no Solana wallet. ", a, ", a free one, to connect.");
      } else {
        a.textContent = "Phantom";
        a.href = "https://phantom.app/download";
        p.append("This browser has no Solana wallet. ", a, " is a free one. Install it, then reload this page.");
      }
      wList.append(p);
      return;
    }
    for (const c of list) {
      const b = el("button", "wallet__pick");
      b.type = "button";
      if (c.icon) b.append(Object.assign(el("img"), { src: c.icon, alt: "", width: 30, height: 30 }));
      else b.append(el("span", "wallet__initial", c.name.slice(0, 1).toUpperCase()));
      b.append(el("span", "wallet__name", c.name));
      b.addEventListener("click", () => connectWith(c));
      wList.append(b);
    }
  }
  function showSigning(w) {
    wList.textContent = "";
    const row = el("div", "wallet__pick");
    row.append(el("span", "wallet__initial", (w.name || "W").slice(0, 1).toUpperCase()), el("span", "wallet__name", w.name || "Wallet"), el("span", "wallet__note", short(w.address)));
    wList.append(row);
  }
  async function connectWith(c) {
    if (connecting || signing) return;
    connecting = true;
    for (const b of $$("button", wList)) b.disabled = true;
    wSay(`Connecting to ${c.name}…`);
    let w = null;
    try {
      w = await c.open();
    } catch (_) {}
    connecting = false;
    if (!w) {
      for (const b of $$("button", wList)) b.disabled = false;
      return wSay("The wallet didn't connect. Nothing was shared.", true);
    }
    renderWallet();
    showSigning(w);
    signIn(w);
  }
  async function postHolder(body) {
    try {
      const r = await fetch(`${FEED}/holder`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(75_000) });
      return await r.json();
    } catch (_) {
      return { message: "The terminal can't be reached. Check your connection and try again." };
    }
  }
  async function signIn(w) {
    const m = walletFor;
    if (!m || signing) return null;
    const W = window.NeuronWallet;
    signing = true;
    update();
    try {
      wSay("Getting the sign-in message ready…");
      const first = await postHolder({ wallet: w.address });
      if (!first.sign) {
        wSay(first.message || "Signing in isn't open right now.", true);
        return null;
      }
      wSay("Approve the message in your wallet. Signing it is free and moves no funds.");
      let signature;
      try {
        signature = await w.sign(new TextEncoder().encode(first.sign));
      } catch (_) {
        wSay("The wallet didn't sign, so nothing changed. Pick it again to try once more.", true);
        listWallets();
        return null;
      }
      wSay("Checking what the wallet holds…");
      const second = await postHolder({ message: first.sign, signature: W.base64(signature) });
      if (!second.pass) {
        wSay(second.message || "Signing in isn't open right now.", true);
        if (second.none) wFoot.hidden = !models.some((x) => !x.holders);
        listWallets();
        return null;
      }
      store.set(PASS_KEY, JSON.stringify({ pass: second.pass, wallet: second.wallet, until: second.until, minUsd: second.minUsd || null }));
      const p = savedPass();
      signing = false;
      dialog.close();
      const said = `Signed in as ${short(second.wallet)}, which holds ${second.minUsd ? `at least ${dollars(second.minUsd)} of NEURON` : "NEURON"}.`;
      if (picked !== m.id && !chat && !log.querySelector(".m")) setPick(m.id);
      announce(picked === m.id || chatModel === m.id ? `${said} You can talk to ${m.name} now.` : `${said} Choose ${m.name} in the model list to talk to it.`);
      settlePass(p);
      return p;
    } finally {
      signing = false;
      renderWallet();
      if (!modelsMenu.hidden) renderModelsMenu();
      update();
    }
  }
  dialog.addEventListener("close", () => settlePass(savedPass()));
  $("[data-wallet-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // a click on the backdrop
  $("[data-wallet-keep]").addEventListener("click", () => {
    dialog.close();
    const free = models.find((x) => !x.holders);
    if (free && picked !== free.id) pickModel(free.id);
    if (finePointer()) input.focus();
  });

  /** The wallet card at the foot of the menu. */
  function renderWallet() {
    const m = holdersModel();
    const W = window.NeuronWallet;
    const w = W && W.current();
    const p = savedPass();
    walletCard.hidden = !m;
    walletIcon.hidden = !m;
    if (!m) return;
    walletCard.textContent = "";
    // Signed in, the card shows the pass's wallet even when the wallet hasn't connected again
    // by itself (it's locked, say): the pass still works for this tab.
    const held = Boolean(p && (!w || p.wallet === w.address));
    const address = held ? p.wallet : w ? w.address : null;
    if (address) {
      const who = el("div", "side__who");
      const mark = el("span", "side__who-icon");
      mark.append(icon("wallet"));
      const text = el("span", "side__who-text");
      text.append(el("b", "", short(address)), el("span", held ? "is-held" : "", held ? (p.minUsd ? `Holds at least ${dollars(p.minUsd)} of NEURON` : "Holds NEURON") : "Connected"));
      const out = el("button", "icon-btn");
      out.type = "button";
      out.title = "Disconnect";
      out.setAttribute("aria-label", "Disconnect the wallet");
      out.append(icon("leave"));
      out.addEventListener("click", disconnect);
      who.append(mark, text, out);
      walletCard.append(who);
      if (!held) {
        const b = el("button", "btn btn--secondary btn--small", `Sign in for ${m.name}`);
        b.type = "button";
        b.addEventListener("click", () => openWallet(m));
        walletCard.append(b);
      }
    } else {
      walletCard.append(el("p", "", `Hold NEURON? Connect your wallet to talk to ${m.name}, our larger model.`));
      const b = el("button", "btn btn--secondary btn--small");
      b.type = "button";
      b.append(icon("wallet"), "Connect wallet");
      b.addEventListener("click", () => openWallet(m));
      walletCard.append(b);
    }
    walletIcon.setAttribute("aria-label", address ? `Wallet ${short(address)}` : "Connect a wallet");
  }
  walletIcon.addEventListener("click", () => {
    const W = window.NeuronWallet;
    if ((W && W.current()) || savedPass()) setRail(false);
    else openWallet(holdersModel());
  });
  function disconnect() {
    const W = window.NeuronWallet;
    const p = savedPass();
    const w = (W && W.current()) || (p && { address: p.wallet });
    if (W) W.forget();
    store.drop(PASS_KEY);
    renderWallet();
    if (!modelsMenu.hidden) renderModelsMenu();
    announce(w ? `Disconnected ${short(w.address)}. Its sign-in on this page has ended.` : "No wallet is connected.");
  }
  window.addEventListener("neuron:wallet", () => {
    renderWallet();
    if (!modelsMenu.hidden) renderModelsMenu();
  });

  // ---- what happened on chain -------------------------------------------------------------
  let receiptOf = null;
  function openReceipt(t) {
    const ev = t.ev;
    if (!ev) return;
    if (receiptOf && receiptOf !== t) unmark(receiptOf);
    receiptOf = t;
    const lane = ev.answerSlot != null;
    const [first, last] = ev.slots || [];
    receiptBody.textContent = "";
    receiptBody.append(el("p", "receipt__lede", "Your message and this reply were written to Neuron Network's testnet. Anyone can look them up in the Explorer."));

    const steps = el("ol", "steps");
    const step = (title, ...text) => {
      const li = el("li");
      const dot = el("span", "steps__dot");
      const ring = el("span");
      ring.append(icon("check"));
      dot.append(ring);
      const words = el("span", "steps__text");
      const line = el("span");
      line.append(...text);
      words.append(el("b", "", title), line);
      li.append(dot, words);
      steps.append(li);
    };
    step("Your message went on chain", "The terminal sent it for you, in one transaction.", ...(ev.promptTx ? [" ", link("See it", `tx/${ev.promptTx}`)] : []));
    if (lane) {
      step("A node wrote the reply", `A node of Neuron Network ran ${t.name} on your message and wrote ${plural(ev.tokens, "word piece")} in ${secs(ev.ms)} s.`);
      step(`Recorded in block ${fmt(ev.answerSlot)}`, "The reply was added to the conversation there.");
    } else {
      step("The chain wrote the reply", `${t.name} chose each of its ${plural(ev.tokens, "word piece")} on chain, in ${plural(ev.steps, "transaction")}.`);
      if (ev.slots) step(first === last ? `In block ${fmt(first)}` : `In blocks ${fmt(first)} to ${fmt(last)}`);
    }
    receiptBody.append(steps);

    const more = el("details", "builders");
    const summary = el("summary", "", "For builders");
    summary.append(icon("down"));
    const dl = el("dl");
    const row = (k, v) => {
      const dd = el("dd");
      dd.append(v);
      dl.append(el("dt", "", k), dd);
    };
    row("Model", t.name);
    if (ev.promptTx) row("Your message", link(short(ev.promptTx), `tx/${ev.promptTx}`));
    if (lane) row("Block", link(fmt(ev.answerSlot), `block/${ev.answerSlot}`));
    else if (ev.slots) row(first === last ? "Block" : "Blocks", link(first === last ? fmt(first) : `${fmt(first)} to ${fmt(last)}`, `block/${first}`));
    if (ev.session) row(lane ? "Conversation" : "Session", link(short(ev.session), `address/${ev.session}`));
    row("Word pieces", fmt(ev.tokens));
    row("Transactions", fmt(ev.steps));
    row("Time", `${secs(ev.ms)} s`);
    more.append(summary, dl);
    receiptBody.append(more);

    const where = lane ? `block/${ev.answerSlot}` : ev.promptTx ? `tx/${ev.promptTx}` : ev.slots ? `block/${first}` : null;
    if (where) {
      const acts = el("div", "receipt__acts");
      const go = el("a", "btn btn--outline btn--small");
      go.href = EXPLORER + where;
      go.target = "_blank";
      go.rel = "noopener";
      go.append("Open in Explorer", icon("out"));
      const share = el("button", "btn btn--secondary btn--small");
      share.type = "button";
      share.append(icon("link"), "Copy link");
      share.addEventListener("click", () => {
        const said = (text) => {
          share.replaceChildren(icon("link"), text);
          setTimeout(() => share.replaceChildren(icon("link"), "Copy link"), 1500);
        };
        if (!navigator.clipboard) return said("Select it in the Explorer");
        navigator.clipboard.writeText(explorerUrl(where)).then(() => said("Copied"), () => said("Select it in the Explorer"));
      });
      acts.append(go, share);
      receiptBody.append(acts);
    }

    receipt.hidden = false;
    app.classList.add("has-receipt");
    t.model.classList.add("is-picked");
    if (t.chain) t.chain.setAttribute("aria-expanded", "true");
    syncScrim();
    receiptHead.focus();
    requestAnimationFrame(() => t.model.scrollIntoView({ block: "nearest" }));
  }
  function unmark(t) {
    t.model.classList.remove("is-picked");
    if (t.chain) t.chain.setAttribute("aria-expanded", "false");
  }
  function closeReceipt(focusBack = true) {
    if (receipt.hidden) return;
    receipt.hidden = true;
    app.classList.remove("has-receipt");
    const t = receiptOf;
    receiptOf = null;
    if (t) {
      unmark(t);
      if (focusBack && t.chain && t.chain.isConnected) t.chain.focus();
    }
    syncScrim();
  }
  $("[data-receipt-close]").addEventListener("click", () => closeReceipt());

  // ---- the menu (a drawer on a phone, foldable to icons on a computer) --------------------
  function syncScrim() {
    scrim.hidden = !(app.classList.contains("menu-open") || app.classList.contains("has-receipt"));
  }
  const main = $("#main");
  function openDrawer() {
    app.classList.add("menu-open");
    main.inert = true;
    menuBtn.setAttribute("aria-expanded", "true");
    syncScrim();
    requestAnimationFrame(() => $(".side__new", side).focus());
  }
  function closeDrawer(focusBack = false) {
    if (!app.classList.contains("menu-open")) return;
    app.classList.remove("menu-open");
    main.inert = false;
    menuBtn.setAttribute("aria-expanded", "false");
    syncScrim();
    if (focusBack) menuBtn.focus();
  }
  function setRail(on) {
    app.classList.toggle("is-rail", on);
    fold.setAttribute("aria-label", on ? "Show the menu" : "Hide the menu");
    fold.setAttribute("aria-expanded", String(!on));
    saved.set(RAIL_KEY, on ? "1" : "0");
  }
  menuBtn.addEventListener("click", openDrawer);
  fold.addEventListener("click", () => (isPhone() ? closeDrawer(true) : setRail(!app.classList.contains("is-rail"))));
  scrim.addEventListener("click", () => {
    closeDrawer(true);
    closeReceipt();
  });
  for (const b of $$("[data-new]")) b.addEventListener("click", newConversation);
  // A link in the drawer closes it on its way.
  side.addEventListener("click", (e) => { if (e.target.closest("a")) closeDrawer(); });

  // ---- commands -----------------------------------------------------------------------------
  const COMMANDS = [
    ["/new", "Start a new conversation. The model forgets this one."],
    ["/session", "Show the account on chain that holds this conversation."],
    ["/clear", "Clear the screen. The conversation carries on."],
    ["/wallet", "Connect your wallet, or disconnect it."],
    ["/help", "List the commands."],
  ];
  function help() {
    const lead = el("p", "", "Anything you type that doesn't start with / goes to the model. The commands:");
    const dl = el("dl", "help");
    for (const [cmd, what] of COMMANDS) dl.append(el("dt", "", cmd), el("dd", "", what));
    note([lead, dl]);
  }
  function command(line) {
    const cmd = line.trim().split(/\s+/)[0].toLowerCase();
    if (cmd === "/help" || cmd === "/?") return help();
    if (cmd === "/new") {
      if (!chat && !log.querySelector(".m")) return tell("This is already a new conversation.", false, true);
      return newConversation();
    }
    if (cmd === "/session") {
      const last = [...turns.values()].reverse().find((t) => t.session);
      if (!last) return note("There's no session yet. Send a message first.");
      return note(["This conversation is in session ", link(short(last.session), `address/${last.session}`), " on Neuron Network. Every transaction of every reply in it is listed there."]);
    }
    if (cmd === "/clear") {
      if (busy) return tell("Wait for the answer to finish first.", true);
      closeReceipt(false);
      log.textContent = "";
      turns.clear();
      pane = newPane();
      return layout();
    }
    if (cmd === "/wallet") {
      const W = window.NeuronWallet;
      if ((W && W.current()) || savedPass()) return disconnect();
      const m = holdersModel();
      if (!m) return note("No model here needs a wallet right now.");
      return openWallet(m);
    }
    note([`There's no command called ${cmd}. Type `, kbd("/help"), " for the list."]);
  }
  const kbd = (text) => el("kbd", "", text);

  // The list under "/": the commands that start with what's typed.
  let cmdList = [];
  let cmdAt = 0;
  function showCmds() {
    const v = input.value;
    cmdList = /^\/\S*$/.test(v) ? COMMANDS.filter(([c]) => c.startsWith(v.toLowerCase())) : [];
    if (!cmdList.length) return closeCmds();
    cmdAt = Math.min(cmdAt, cmdList.length - 1);
    cmds.textContent = "";
    cmds.append(el("p", "menu__label", "Commands"));
    cmdList.forEach(([c, what], i) => {
      const o = el("div", "menu__cmd");
      o.id = `cmd-${c.slice(1)}`;
      o.setAttribute("role", "option");
      o.setAttribute("aria-selected", String(i === cmdAt));
      o.append(el("b", "", c), el("span", "", what));
      o.addEventListener("mousedown", (e) => e.preventDefault()); // the box keeps the focus
      o.addEventListener("click", () => runCmd(c));
      cmds.append(o);
    });
    cmds.append(el("p", "menu__keys", "↑ ↓ to move · Enter to pick · Esc to close"));
    cmds.hidden = false;
    slash.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-activedescendant", `cmd-${cmdList[cmdAt][0].slice(1)}`);
  }
  function closeCmds() {
    if (cmds.hidden) return;
    cmds.hidden = true;
    slash.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    cmdAt = 0;
  }
  function remember(text) {
    if (typed[typed.length - 1] !== text) typed.push(text);
    typed = typed.slice(-50);
    store.set(TYPED_KEY, JSON.stringify(typed));
    back = -1;
  }
  function runCmd(c) {
    input.value = "";
    closeCmds();
    remember(c);
    tell("");
    command(c);
    fit();
    update();
    if (!dialog.open) input.focus();
  }
  slash.addEventListener("click", () => {
    if (!open) return;
    if (!cmds.hidden) {
      closeCmds();
      return input.focus();
    }
    input.value = "/";
    input.focus();
    cmdAt = 0;
    showCmds();
    update();
  });

  // ---- the box ------------------------------------------------------------------------------
  let hintKept = false; // the hint says something the next keystroke clears, not the default
  function tell(text, isError = false, kept = false) {
    hint.textContent = "";
    if (text) hint.append(...[].concat(text));
    hint.classList.toggle("is-error", isError);
    hintKept = Boolean(text) && (isError || kept);
  }
  /** The box grows with what's typed, up to a few lines. */
  function fit() {
    input.style.height = "auto";
    const edge = input.offsetHeight - input.clientHeight;
    input.style.height = `${Math.min(input.scrollHeight + edge, 200)}px`;
  }
  let checked = false; // whether the terminal has been asked yet
  function update() {
    input.disabled = !open;
    sendBtn.disabled = !open || busy || signing || !input.value.trim() || input.value.length > textMax;
    const home = app.classList.contains("is-home");
    input.placeholder = !open && checked ? "Not open right now"
      : busy ? "The model is answering…"
      : open && checked && !models.length ? "No model is running right now"
      : privateOn ? "Ask privately. It isn't written on the chain"
      : home ? "Ask anything, or type / for a command"
      : "Reply, or type / for a command";
    for (const b of $$("[data-pick]")) {
      b.disabled = busy || signing || !models.length;
      b.title = busy ? "You can switch model once this reply is written" : "";
    }
    slash.disabled = !open;
    for (const b of $$("[data-ideas] button")) b.disabled = !open || busy;
    privateBtn.disabled = busy;
    const n = input.value.length;
    count.textContent = n > textMax - 100 ? `${n}/${textMax}` : "";
    count.classList.toggle("is-over", n > textMax);
    if (open && !hintKept) tell("");
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    // Spaces collapsed the way the terminal collapses them, so the line on screen is the one it numbers.
    const text = input.value.replace(/\s+/g, " ").trim();
    if (!open || !text) return;
    closeCmds();
    tell("");
    const isCommand = text.startsWith("/");
    if (isCommand || !privateOn) remember(text);
    if (isCommand) {
      input.value = "";
      fit();
      command(text);
      update();
      return;
    }
    if (busy) return tell("Wait for the answer to your last message.", true);
    if (text.length > textMax) return tell(`A message can be up to ${textMax} characters.`, true);
    input.value = "";
    fit();
    if (privateOn) sendPrivate(text);
    else sendMessage(text);
  });
  input.addEventListener("input", () => {
    if (hintKept) tell("");
    fit();
    showCmds();
    update();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (!cmds.hidden && cmdList.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        cmdAt = (cmdAt + (e.key === "ArrowDown" ? 1 : -1) + cmdList.length) % cmdList.length;
        return showCmds();
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return runCmd(cmdList[cmdAt][0]);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return closeCmds();
      }
    }
    // Enter sends. A message is one paragraph (the terminal joins its lines), so Shift+Enter
    // adds nothing.
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.shiftKey) form.requestSubmit ? form.requestSubmit() : sendBtn.click();
      return;
    }
    if (e.key === "Escape") {
      input.value = "";
      back = -1;
      fit();
      update();
      return;
    }
    // The arrow keys bring back what was typed before, as in a terminal, when the box is empty
    // or already showing an earlier line.
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || !typed.length) return;
    if (input.value && !(back >= 0 && input.value === typed[back])) return;
    if (e.key === "ArrowUp") back = back < 0 ? typed.length - 1 : Math.max(0, back - 1);
    else back = back < 0 ? -1 : back + 1 >= typed.length ? -1 : back + 1;
    e.preventDefault();
    input.value = back < 0 ? "" : typed[back];
    fit();
    update();
    requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
  });
  for (const b of $$("[data-ideas] button")) {
    b.addEventListener("click", () => {
      if (!open || busy) return;
      input.value = b.textContent;
      form.requestSubmit ? form.requestSubmit() : sendBtn.click();
    });
  }

  // Clicks outside a menu close it; Escape closes what's on top.
  document.addEventListener("click", (e) => {
    if (!modelsMenu.hidden && !e.target.closest("[data-models-menu], [data-pick], [data-open-models]")) closeModels(false);
    if (!cmds.hidden && !e.target.closest("[data-box]")) closeCmds();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || dialog.open) return;
    if (!receipt.hidden && !e.defaultPrevented) {
      closeReceipt();
      return;
    }
    if (app.classList.contains("menu-open")) closeDrawer(true);
  });
  window.addEventListener("resize", () => {
    if (!isPhone()) closeDrawer();
    if (!modelsMenu.hidden) placeModels();
    fit();
  });

  // ---- the home page's cards: the live story, the models, the explorer --------------------
  for (let i = 0; i < 16; i++) blocksShow.append(el("i", i === 15 ? "is-new" : i > 11 ? "is-recent" : ""));
  const CAST = { lily: "var(--cast-lily)", ben: "var(--cast-ben)", max: "var(--cast-max)", narrator: "var(--cast-story)" };
  async function loadNow() {
    if (!app.classList.contains("is-home") || document.hidden || isPhone()) return;
    try {
      const r = await fetch(INFO, { cache: "no-store", signal: AbortSignal.timeout?.(8000) });
      if (!r.ok) return;
      const info = await r.json();
      const said = (info.turns || []).filter((t) => t && typeof t.line === "string" && t.line).sort((a, b) => b.n - a.n);
      if (said.length) {
        storyShow.textContent = "";
        for (const t of said.slice(0, 2).reverse()) {
          const row = el("span");
          const who = el("b", "", t.name || t.who || "");
          who.style.color = CAST[t.who] || "var(--color-text-secondary)";
          row.append(who, " ", t.line);
          storyShow.append(row);
        }
        storyShow.append(el("span", "card__faint", "writing the next line…"));
      }
      const slot = Math.max(0, ...said.map((t) => t.answerSlot || (t.slots && t.slots[1]) || 0));
      if (slot) blockNo.textContent = `block ${fmt(slot)}`;
    } catch (_) {}
  }

  // ---- whether the terminal is open ---------------------------------------------------------
  function setOpen(isOpen, state) {
    const was = open;
    open = isOpen;
    checked = true;
    if (!isOpen) bringing(false);
    const label = isOpen ? "Live on testnet" : state === "down" ? "Can't reach it" : "Closed";
    for (const p of [pill, liveMini]) {
      p.classList.toggle("is-live", isOpen);
      p.classList.toggle("is-down", state === "down");
    }
    pillLabel.textContent = label;
    liveMiniLabel.textContent = label;
    if (!isOpen) {
      const story = el("a", "", "live story");
      story.href = "../story/";
      const again = el("button", "again", "Try again");
      again.type = "button";
      again.addEventListener("click", () => {
        tell(waiting("Connecting to the model…"));
        check();
      });
      tell(state === "down" ? ["The terminal can't be reached right now. This page keeps trying. ", again] : ["The terminal isn't open right now. The ", story, " is still running."], state === "down", true);
    } else if (!was) tell("");
    update();
    if (isOpen && !was && finePointer() && !dialog.open) input.focus();
  }
  const waiting = (text) => el("span", "wait", text);
  // A conversation from before is on its way back: one line where it will be, for ten seconds
  // at most. Its hello draws over it (redraw).
  let back10 = null;
  function bringing(on) {
    clearTimeout(back10);
    if (!on) {
      const b = pane.querySelector(".m--back");
      if (b) b.remove();
      return layout();
    }
    const n = note(waiting("Bringing back your conversation…"));
    n.classList.add("m--back");
    back10 = setTimeout(() => {
      if (n.isConnected) n.textContent = "Your last conversation didn't load. It may have ended.";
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
        await checkPrivate();
      } else if (r.status === 404) setOpen(false, "closed");
      else setOpen(open);
    } catch (_) {
      setOpen(false, "down");
    }
  }

  // ---- start ------------------------------------------------------------------------------
  setRail(saved.get(RAIL_KEY) === "1");
  saved.drop("neuron.cli.view");
  document.documentElement.classList.remove("pre-rail", "pre-chat");
  renderRecents();
  if (chat) bringing(true);
  layout();
  update();
  check().then(() => {
    if (chat) connect();
    loadNow();
  });
  if (window.NeuronWallet) window.NeuronWallet.resume().then(renderWallet);
  setInterval(() => {
    if (document.hidden) return;
    check();
    loadNow();
  }, 20_000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    check();
    loadNow();
  });
})();
