// The picture of a reader's character in the story, and the link that shows it.
//
// A reader whose character was in the story can share that visit. The link they post is
// /feed/share/<wallet>/<n> (routes.cjs), where n is the turn of any line of the visit: a
// small page that names this picture as its preview and sends a person on to the reader's
// profile. The picture is 1200 by 630, in the site's own look: the mark, the character ("Mia,
// a shy cat who loves the moon") and the line it said, exactly as the model wrote it.
//
// It is drawn by a second process, started the first time a picture is asked for and stopped
// again when none has been for a while. The drawing library is native code, and the story
// must not stop because a picture went wrong: whatever happens over there, the terminal
// answers "no picture" and carries on.
//
// Words are set in the site's faces. JetBrains Mono is in the repo (apps/site/fonts). Satoshi isn't:
// the site loads it from Fontshare, and we haven't checked that its licence lets us hand its
// files on. packages/model/scripts/fetch.sh downloads them from Fontshare (NEURON_FETCH_FONTS=1) into
// packages/model/weights/fonts. Without them, or without the drawing library, there are no pictures and
// a shared link shows the site's own card.

const fs = require("fs");
const path = require("path");
const { fork } = require("child_process");

const W = 1200;
const H = 630;
const ROOT = path.join(__dirname, "..", "..", "..");
const filesFor = (fonts) => ({
  bold: path.join(fonts, "Satoshi-Bold.ttf"),
  medium: path.join(fonts, "Satoshi-Medium.ttf"),
  mono: path.join(ROOT, "apps", "site", "fonts", "jetbrains-mono.woff2"),
  mark: path.join(ROOT, "apps", "site", "brand", "neuron-mark.png"),
  smoke: path.join(ROOT, "docs", "brand", "neuron-background-3000x1000.png"),
});
// The site's colours (apps/site/tokens.css).
const INK = { bg: "#0b0a0f", bone: "#faf7f2", secondary: "#aba5ad", narrator: "#c2b2be", live: "#14f195" };

// ---- which moment, and the words about it ----------------------------------------------------

const oneLine = (s) => String(s || "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();

/** What a picture shows, from a visit as profiles.cjs keeps it ({ n, name, about, lines }), or
 *  null if the visit has no line. The line is the character's own; if it said nothing, the
 *  narrator's line that brought it in. */
function momentOf(visit) {
  if (!visit || !Array.isArray(visit.lines)) return null;
  const said = visit.lines.filter((l) => l && oneLine(l.line));
  const hero = said.find((l) => l.who === visit.name) || said.find((l) => !l.who) || said[0];
  if (!hero) return null;
  return { n: visit.n, name: visit.name, about: visit.about, who: hero.who || null, line: oneLine(hero.line), own: hero.who === visit.name };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clip = (s, max) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/** The words a link preview shows beside the picture. */
function wordsFor(m) {
  const who = `${m.name}, ${m.about},`;
  return {
    title: `${m.name} is in the live story`,
    description: m.own ? clip(`${who} said: “${m.line}” Every word is chosen on chain.`, 200) : clip(`${who} came into the story. Every word is chosen on chain.`, 200),
    alt: m.own ? clip(`${m.name}, ${m.about}. ${m.name} said: ${m.line}`, 400) : clip(`${m.name}, ${m.about}, comes into the story. The narrator wrote: ${m.line}`, 400),
  };
}

/** What the post says when a reader shares the visit: theirs to change before they send it.
 *  The link is added after it. */
const postFor = (m) => `Meet ${m.name}, ${m.about}. I put ${m.name} into a story that an AI writes live on @NeuronNetworkAI, every word chosen on chain.`;

/** The page a shared link opens. A link preview reads its head; a person is sent on to `to`
 *  by the script (not by a redirect, which a preview would follow past the picture). `image`
 *  is the picture's address, or null for the site's own card. */
function sharePage({ site, to, url, image, moment }) {
  const w = moment ? wordsFor(moment) : { title: "A reader's character in the live story", description: "Readers put a character of their own into a story that is written on chain, one word at a time.", alt: "Neuron Network. A blockchain built to run large language models." };
  const img = image || `${site}/brand/og-card.png?v=5`;
  const dest = `${site}${to}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(w.title)} · Neuron Network</title>
<meta name="description" content="${esc(w.description)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="${INK.bg}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Neuron Network">
<meta property="og:title" content="${esc(w.title)}">
<meta property="og:description" content="${esc(w.description)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="${W}">
<meta property="og:image:height" content="${H}">
<meta property="og:image:alt" content="${esc(w.alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@NeuronNetworkAI">
<link rel="canonical" href="${esc(dest)}">
<style>html{background:${INK.bg};color:${INK.bone};font:16px/1.5 system-ui,sans-serif}body{margin:0;padding:48px 24px}a{color:inherit}</style>
</head>
<body>
<p><a href="${esc(dest)}">${esc(w.title)}</a></p>
<script>location.replace(${JSON.stringify(dest).replace(/</g, "\\u003c")});</script>
</body>
</html>
`;
}

// ---- drawing (in the second process) -----------------------------------------------------------

/** `text` in lines no wider than `max`, breaking between words (and inside a word only if it
 *  alone is too wide). */
function wrap(ctx, text, max) {
  const lines = [];
  let line = "";
  for (let word of text.split(" ")) {
    while (ctx.measureText(word).width > max) {
      // A word wider than the line: as much of it as fits, then the rest.
      let cut = word.length - 1;
      while (cut > 1 && ctx.measureText(`${line ? `${line} ` : ""}${word.slice(0, cut)}`).width > max) cut -= 1;
      lines.push(`${line ? `${line} ` : ""}${word.slice(0, cut)}`);
      line = "";
      word = word.slice(cut);
    }
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The same number of lines as `wrap` gives at `max`, with the lines as even as they can be. */
function balanced(ctx, text, max) {
  const want = wrap(ctx, text, max);
  if (want.length < 2) return want;
  let lo = max / want.length;
  let hi = max;
  let best = want;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const got = wrap(ctx, text, mid);
    if (got.length <= want.length) {
      best = got;
      hi = mid;
    } else lo = mid;
  }
  return best;
}

/** Makes `draw(moment)`, which gives the picture as PNG bytes. Throws if the drawing library
 *  or a file it needs isn't there. */
async function painter(files) {
  const { createCanvas, GlobalFonts, loadImage } = require("@napi-rs/canvas");
  for (const [k, f] of Object.entries(files)) if (!fs.existsSync(f)) throw new Error(`no ${k} file: ${f}`);
  GlobalFonts.registerFromPath(files.bold, "Satoshi");
  GlobalFonts.registerFromPath(files.medium, "Satoshi");
  GlobalFonts.registerFromPath(files.mono, "JetBrains Mono");
  const [mark, smoke] = await Promise.all([loadImage(files.mark), loadImage(files.smoke)]);

  // What every picture shares, drawn once: the ground, the smoke in the corner, the mark and
  // the name, the live label, the address.
  const PAD_X = 72;
  const PAD_Y = 54;
  const base = createCanvas(W, H);
  {
    const c = base.getContext("2d");
    c.fillStyle = INK.bg;
    c.fillRect(0, 0, W, H);
    const sw = (smoke.width / smoke.height) * H;
    c.drawImage(smoke, W - sw, 0, sw, H);
    // The smoke shows in the bottom right corner and is gone by 70% of the way out.
    c.save();
    c.translate(W, H);
    c.scale(W * 0.7, H * 0.9);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, "rgba(11,10,15,0)");
    g.addColorStop(0.7, INK.bg);
    g.addColorStop(1, INK.bg);
    c.fillStyle = g;
    c.fillRect(-2, -2, 4, 4);
    c.restore();

    const mh = 38;
    const mw = (mark.width / mark.height) * mh;
    c.drawImage(mark, PAD_X, PAD_Y, mw, mh);
    c.textBaseline = "middle";
    c.fillStyle = INK.bone;
    c.font = "700 24px Satoshi";
    c.letterSpacing = "-0.24px";
    c.fillText("Neuron Network", PAD_X + mw + 12, PAD_Y + mh / 2 + 1);
    c.letterSpacing = "0px";

    c.font = '400 18px "JetBrains Mono"';
    const label = "live story";
    const lw = c.measureText(label).width;
    const cy = PAD_Y + mh / 2;
    c.fillStyle = INK.live;
    c.fillText(label, W - PAD_X - lw, cy + 1);
    const dx = W - PAD_X - lw - 9 - 9;
    c.globalAlpha = 0.18;
    c.beginPath();
    c.arc(dx, cy, 9, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(dx, cy, 4.5, 0, Math.PI * 2);
    c.fill();

    c.textBaseline = "alphabetic";
    c.fillStyle = INK.secondary;
    const site = "neuronnetwork.dev/story";
    c.fillText(site, W - PAD_X - c.measureText(site).width, H - PAD_Y);
  }
  const TOP = PAD_Y + 38 + 24; // under the mark
  const BOTTOM = H - PAD_Y - 18 - 24; // above the foot
  const LINE_MAX = 975;
  const LEAD = 1.12;

  return function draw(m) {
    const canvas = createCanvas(W, H);
    const c = canvas.getContext("2d");
    c.drawImage(base, 0, 0);

    // The line, as large as fits: from 72 px down to 33, then cut short.
    const room = BOTTOM - TOP - 22 - 21;
    const style = m.who ? "700" : "italic 500";
    let size = 72;
    let lines;
    for (; ; size -= 3) {
      c.font = `${style} ${size}px Satoshi`;
      c.letterSpacing = `${(-0.025 * size).toFixed(2)}px`;
      lines = balanced(c, m.line, LINE_MAX);
      if (lines.length * size * LEAD <= room || size <= 33) break;
    }
    const most = Math.max(1, Math.floor(room / (size * LEAD)));
    if (lines.length > most) {
      lines = wrap(c, m.line, LINE_MAX).slice(0, most);
      let last = lines[most - 1];
      while (last && c.measureText(`${last}…`).width > LINE_MAX) last = last.replace(/\s*\S+$/, "");
      lines[most - 1] = `${last}…`;
    }

    // Who, then the line, the two centred between the mark and the foot.
    const block = 22 + 21 + lines.length * size * LEAD;
    let y = TOP + (BOTTOM - TOP - block) / 2;
    c.letterSpacing = "0px";
    c.textBaseline = "top";
    c.font = '400 22px "JetBrains Mono"';
    let x = PAD_X;
    const say = (text, colour) => {
      c.fillStyle = colour;
      c.fillText(text, x, y);
      x += c.measureText(text).width;
    };
    if (m.who) {
      say(m.name, INK.bone);
      say(`, ${m.about}`, INK.secondary);
    } else {
      say("Narrator", INK.narrator);
      say(`, bringing in ${m.name}, ${m.about}`, INK.secondary);
    }
    y += 22 + 21;

    c.font = `${style} ${size}px Satoshi`;
    c.letterSpacing = `${(-0.025 * size).toFixed(2)}px`;
    c.fillStyle = m.who ? INK.bone : "#e9dfe6";
    c.textBaseline = "alphabetic";
    for (const [i, line] of lines.entries()) c.fillText(line, PAD_X, y + i * size * LEAD + size * 0.86);

    c.letterSpacing = "0px";
    c.font = '400 18px "JetBrains Mono"';
    c.fillStyle = INK.secondary;
    c.fillText("A reader's character. Every word is chosen on chain.", PAD_X, H - PAD_Y);
    return canvas.toBuffer("image/png");
  };
}

// The second process: draws what it's sent, and stops by itself when it has been idle.
if (require.main === module && process.argv[2] === "--draw" && process.send) {
  const IDLE_MS = 10 * 60_000;
  let idle = setTimeout(() => process.exit(0), IDLE_MS);
  const ready = painter(filesFor(process.argv[3]));
  ready.catch(() => {}); // told to whoever asks, below
  process.on("message", async ({ id, moment }) => {
    clearTimeout(idle);
    let draw;
    try {
      draw = await ready;
    } catch (e) {
      // Nothing can be drawn here at all (the library or a file didn't load).
      process.send({ id, error: e.message || "couldn't start", never: true });
      return process.exit(0);
    }
    try {
      process.send({ id, png: draw(moment).toString("base64") });
    } catch (e) {
      process.send({ id, error: e.message || "couldn't draw" });
    }
    idle = setTimeout(() => process.exit(0), IDLE_MS);
  });
  process.on("disconnect", () => process.exit(0));
}

// ---- the terminal's side -------------------------------------------------------------------

const DEFAULT_LIMITS = {
  kept: 120, // pictures held in memory (a picture is a few hundred KB)
  queued: 24, // pictures waiting to be drawn; past this, one more is turned away
  drawMs: 8000, // how long one may take before the second process is stopped
};

class Cards {
  constructor({ fonts, limits = {}, script = __filename, log = () => {} } = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.fonts = fonts;
    this.script = script;
    this.log = log;
    this.cache = new Map(); // key -> PNG bytes, the newest last
    this.waiting = new Map(); // key -> the promise of one being drawn
    this.jobs = new Map(); // id -> { resolve, timer }
    this.child = null;
    this.seq = 0;
    this.why = null; // why there are no pictures here, once known
  }

  /** Whether pictures can be drawn here: the library and every file are in place. */
  get ready() {
    if (this.why === null) {
      try {
        require.resolve("@napi-rs/canvas");
        const missing = Object.values(filesFor(this.fonts)).find((f) => !fs.existsSync(f));
        this.why = missing ? `no ${path.relative(ROOT, missing)}` : "";
      } catch (_) {
        this.why = "the drawing library isn't installed";
      }
      if (this.why) this.log(`no pictures of readers' characters: ${this.why}`);
    }
    return this.why === "";
  }

  start() {
    const child = fork(this.script, ["--draw", this.fonts], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
    this.child = child;
    // It never keeps the terminal from stopping, and stops with it (its channel closes).
    child.unref();
    if (child.channel) child.channel.unref();
    child.on("message", ({ id, png, error, never }) => {
      // It can't draw at all: there are no pictures here until the terminal starts again.
      if (never) this.why = error;
      this.settle(id, png ? Buffer.from(png, "base64") : null, error);
    });
    const gone = () => {
      if (this.child === child) this.child = null;
      // Whatever it was drawing is lost with it.
      for (const id of [...this.jobs.keys()]) this.settle(id, null, "the drawing process stopped");
    };
    child.on("exit", gone);
    child.on("error", gone);
  }

  settle(id, png, error) {
    const job = this.jobs.get(id);
    if (!job) return;
    this.jobs.delete(id);
    clearTimeout(job.timer);
    if (error) this.log(`a picture wasn't drawn: ${error}`);
    job.resolve(png);
  }

  /** The picture for `moment`, as PNG bytes, or null if it can't be drawn right now. `key`
   *  names it: the same key is drawn once and kept. */
  picture(key, moment) {
    const have = this.cache.get(key);
    if (have) {
      this.cache.delete(key);
      this.cache.set(key, have);
      return Promise.resolve(have);
    }
    if (!this.ready || !moment) return Promise.resolve(null);
    const going = this.waiting.get(key);
    if (going) return going;
    if (this.jobs.size >= this.limits.queued) return Promise.resolve(null);
    const p = new Promise((resolve) => {
      if (!this.child || !this.child.connected) this.start();
      const id = ++this.seq;
      const timer = setTimeout(() => {
        // Stuck: stop it, and the next picture starts a new one.
        if (this.child) this.child.kill("SIGKILL");
        this.settle(id, null, "it took too long");
      }, this.limits.drawMs);
      this.jobs.set(id, { resolve, timer });
      try {
        this.child.send({ id, moment });
      } catch (e) {
        this.settle(id, null, e.message);
      }
    }).then((png) => {
      this.waiting.delete(key);
      if (png) {
        this.cache.set(key, png);
        while (this.cache.size > this.limits.kept) this.cache.delete(this.cache.keys().next().value);
      }
      return png;
    });
    this.waiting.set(key, p);
    return p;
  }

  /** Draws one picture and throws it away, so that `ready` is known for real before the first
   *  shared link is opened: files in place don't prove the library loads on this machine. */
  async check() {
    if (!this.ready) return false;
    const png = await this.picture("\u0000check", { n: 0, name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!", own: true });
    this.cache.delete("\u0000check");
    if (!png && this.why === "") this.why = "a picture couldn't be drawn";
    this.log(png ? "pictures of readers' characters: ready" : `no pictures of readers' characters: ${this.why}`);
    return Boolean(png);
  }

  stop() {
    if (this.child) this.child.kill();
    this.child = null;
  }
}

module.exports = { Cards, momentOf, wordsFor, postFor, sharePage, wrap, balanced, W, H };
