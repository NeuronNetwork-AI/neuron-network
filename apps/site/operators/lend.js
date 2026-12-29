(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const BASE = LOCAL ? "http://127.0.0.1:4174" : "";
  const EVERY_MS = 30_000;
  const currentWallet = () => (window.NeuronWallet ? window.NeuronWallet.current() : null);
  const base64 = (bytes) => window.NeuronWallet.base64(bytes);

  const ui = {
    mine: $("[data-mine]"),
    note: $("[data-mine-note]"),
    rows: $("[data-mine-rows]"),
    form: $("[data-link]"),
    answer: $("[data-link-answer]"),
    cmd: $("[data-link-cmd]"),
    cmdText: $("[data-link-cmd-text]"),
    copy: $("[data-link-copy]"),
  };

  const STATUS = {
    "waiting for its card check": "Linked. The machine has not asked to join yet: it does that after its cards pass their check. Start it.",
    "waiting for the gate": "The machine asked to join, and its wallet doesn't pass the gate yet.",
    trial: "Working on a trial: a quarter of a full share of requests until it has 100 correct answers.",
    working: "Working, with a full share of requests.",
    "paused by the gate": "Paused: its wallet doesn't pass the gate now. It gets no new work, and what it held went to other machines. It carries on by itself when the wallet passes.",
    out: "Out: three wrong answers. The others of this wallet carry on.",
    blocked: "Blocked: three machines of this wallet were taken out, so none of them gets work and it can't link new ones until the team lets it lend again.",
    removed: "Taken off the list by the team. It is not let in again by itself.",
  };

  const short = (s) => `${s.slice(0, 4)}…${s.slice(-4)}`;
  const say = (node, text) => {
    node.hidden = false;
    node.textContent = text;
  };

  function row(m) {
    const tr = document.createElement("tr");
    const cell = (label, text, title) => {
      const td = Object.assign(document.createElement("td"), { textContent: text });
      td.dataset.label = label;
      if (title) td.title = title;
      return td;
    };
    tr.append(cell("Machine", short(m.key), m.key), cell("Status", m.status, STATUS[m.status]), cell("Correct answers", String(m.written)), cell("Wrong answers", String(m.wrong)));
    return tr;
  }

  const post = (path, body) => fetch(`${BASE}/feed/operators/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(10_000) });
  const signed = async (wallet, text) => base64(await wallet.sign(new TextEncoder().encode(text)));

  let signIn = { address: null, answer: null };
  async function askForPass(me) {
    const first = await post("sign-in", { wallet: me.address });
    if (!first.ok) return first;
    const { sign: message } = await first.json();
    const second = await post("sign-in", { message, signature: await signed(me, message) });
    return second.ok ? (await second.json()).pass : second;
  }
  function passOf(me) {
    if (signIn.address !== me.address) signIn = { address: me.address, answer: askForPass(me) };
    return signIn.answer;
  }

  let shown = null;
  async function load() {
    const me = currentWallet();
    if (!me) {
      shown = null;
      ui.mine.hidden = true;
      ui.form.hidden = true;
      return say(ui.note, "Connect your wallet with the button at the top of the page to link a machine and see yours.");
    }
    ui.form.hidden = false;
    let res;
    try {
      const pass = await passOf(me);
      res = typeof pass === "string" ? await post("mine", { pass }) : pass;
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      if (shown === me.address) return;
      ui.mine.hidden = true;
      return say(ui.note, res && res.status === 404 ? "Lending with a wallet isn't open here yet." : "Your machines didn't load. This page tries again every 30 seconds.");
    }
    const { machines } = await res.json();
    shown = me.address;
    if (!machines.length) {
      ui.mine.hidden = true;
      return say(ui.note, "No machine is linked to this wallet yet.");
    }
    ui.note.hidden = true;
    ui.rows.replaceChildren(...machines.map(row));
    ui.mine.hidden = false;
  }

  async function link(machine) {
    const me = currentWallet();
    if (!me) return "Connect your wallet first.";
    let made;
    try {
      const res = await post("link", { wallet: me.address, machine });
      made = await res.json();
      if (!res.ok) return made.message || "That machine can't be linked here.";
    } catch {
      return "The words to sign didn't load. Try again in a moment.";
    }
    say(ui.answer, "Approve the message in your wallet. Signing it is free and moves no funds.");
    let signature;
    try {
      signature = await signed(me, made.sign);
    } catch {
      return "Nothing was linked, because the wallet didn't sign.";
    }
    ui.cmdText.textContent = `neuron-node link --to ${made.signIn.uri} --data-dir "<the folder you gave --data-dir>" --words ${base64(new TextEncoder().encode(made.sign))} --signature ${signature}`;
    ui.cmd.hidden = false;
    return "Signed. Now run this on the machine, within five minutes. The machine signs too, and the link counts only when both have.";
  }

  ui.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    ui.cmd.hidden = true;
    say(ui.answer, "Preparing…");
    say(ui.answer, await link(ui.form.elements.machine.value.trim()));
  });

  ui.copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(ui.cmdText.textContent);
      ui.copy.textContent = "Copied";
    } catch {
      ui.copy.textContent = "Select and copy";
    }
    setTimeout(() => (ui.copy.textContent = "Copy"), 1500);
  });

  window.addEventListener("neuron:wallet", load);
  load();
  setInterval(() => {
    if (!document.hidden) load();
  }, EVERY_MS);
})();
